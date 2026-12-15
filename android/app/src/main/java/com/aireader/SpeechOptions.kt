package com.aireader

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.net.URL
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import javax.net.ssl.HttpsURLConnection

internal object SpeechOptions {
  private const val alias = "reader-speech-key"
  private val cloudVoices = setOf("en-US-JennyNeural", "en-US-GuyNeural", "en-GB-SoniaNeural", "en-GB-RyanNeural")
  private fun prefs(c: Context) = c.getSharedPreferences("speech-settings", Context.MODE_PRIVATE)
  fun cloud(c: Context, book: String) = prefs(c).getString("voice:$book", null)?.takeIf { it in cloudVoices }
  fun rules(c: Context) = prefs(c).getString("pronunciation", "").orEmpty()
  fun setRules(c: Context, text: String) {
    require(text.length <= 4000)
    prefs(c).edit().putString("pronunciation", text).apply()
  }

  @Volatile private var cached: Pair<String,List<Pair<Regex,String>>>? = null
  fun pronounce(text: String, dictionary: String): String {
    if (dictionary.isBlank()) return text
    val rules = cached?.takeIf { it.first == dictionary }?.second ?: dictionary.lineSequence().mapNotNull {
      val name = it.substringBefore('=').trim()
      val spoken = it.substringAfter('=', "").trim()
      if (name.length !in 1..60 || spoken.length !in 1..80) null
      else Regex("(?<![\\p{L}\\p{N}])" + Regex.escape(name) + "(?![\\p{L}\\p{N}])", RegexOption.IGNORE_CASE) to spoken
    }.take(80).sortedByDescending { it.first.pattern.length }.toList().also { cached = dictionary to it }
    // One pass, so a replacement can never recursively expand another rule.
    val matches = rules.flatMap { (pattern, spoken) -> pattern.findAll(text).map { it.range to spoken }.toList() }
    if (matches.isEmpty()) return text
    return buildString {
      var cursor = 0
      for ((range, spoken) in matches.sortedBy { it.first.first }) {
        if (range.first < cursor) continue
        append(text, cursor, range.first)
        append(spoken)
        cursor = range.last + 1
      }
      append(text, cursor, text.length)
    }
  }

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (store.getKey(alias, null) as? SecretKey)?.let { return it }
    return KeyGenerator.getInstance("AES", "AndroidKeyStore").apply {
      init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
    }.generateKey()
  }

  fun configure(c: Context, book: String, voice: String, region: String, secret: String) {
    require(book.isNotBlank())
    val edit = prefs(c).edit()
    if (voice.isEmpty()) {
      edit.remove("voice:$book").remove("key:$book").remove("region:$book").commit()
      return
    }
    require(voice in cloudVoices && region.matches(Regex("[a-z][a-z0-9]{2,39}")) && secret.length in 10..256) {
      "Enter a valid Azure Speech region and key."
    }
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
    val encrypted = Base64.encodeToString(cipher.iv + cipher.doFinal(secret.toByteArray()), Base64.NO_WRAP)
    check(edit.putString("voice:$book", voice).putString("region:$book", region).putString("key:$book", encrypted).commit())
  }

  fun clear(c: Context) {
    prefs(c).edit().clear().commit()
    runCatching { KeyStore.getInstance("AndroidKeyStore").apply { load(null) }.deleteEntry(alias) }
  }

  fun speak(c: Context, book: String, voice: String, text: String, rate: Float, cancelled: () -> Boolean): FloatArray {
    val p = prefs(c)
    val region = p.getString("region:$book", null) ?: error("Reconnect Azure Speech.")
    require(region.matches(Regex("[a-z][a-z0-9]{2,39}")) && voice in cloudVoices)
    val sealed = Base64.decode(p.getString("key:$book", ""), Base64.NO_WRAP)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply {
      init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed.copyOfRange(0, 12)))
    }
    val secret = cipher.doFinal(sealed.copyOfRange(12, sealed.size)).decodeToString()
    val xml = android.text.TextUtils.htmlEncode(text)
    val locale = voice.take(5)
    val body = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='$locale'>" +
      "<voice name='$voice'><prosody rate='" + rate + "'>" + xml + "</prosody></voice></speak>"
    val connection = URL("https://$region.tts.speech.microsoft.com/cognitiveservices/v1").openConnection() as HttpsURLConnection
    return try {
      connection.instanceFollowRedirects = false
      connection.connectTimeout = 10000
      connection.readTimeout = 30000
      connection.requestMethod = "POST"
      connection.doOutput = true
      connection.setRequestProperty("Ocp-Apim-Subscription-Key", secret)
      connection.setRequestProperty("Content-Type", "application/ssml+xml")
      connection.setRequestProperty("X-Microsoft-OutputFormat", "raw-24khz-16bit-mono-pcm")
      connection.setRequestProperty("User-Agent", "AI-Book-Reader")
      if (cancelled() || cloud(c, book) != voice) throw InterruptedException()
      connection.outputStream.use { it.write(body.toByteArray()) }
      check(connection.responseCode == 200) { "Azure Speech could not play this passage. Check the key, usage and region." }
      val bytes = connection.inputStream.use { stream ->
        val out = java.io.ByteArrayOutputStream()
        val buffer = ByteArray(32768)
        while (true) {
          if (cancelled() || cloud(c, book) != voice) throw InterruptedException()
          val n = stream.read(buffer)
          if (n < 0) break
          check(out.size() + n <= 30000000)
          out.write(buffer, 0, n)
        }
        out.toByteArray()
      }
      check(bytes.isNotEmpty() && bytes.size % 2 == 0)
      val pcm = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
      FloatArray(bytes.size / 2) { pcm.short / 32768f }
    } finally { connection.disconnect() }
  }
}
