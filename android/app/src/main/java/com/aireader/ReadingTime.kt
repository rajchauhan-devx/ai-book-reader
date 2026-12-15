package com.aireader

import android.content.Context
import java.text.SimpleDateFormat
import java.util.*

internal object ReadingTime {
  private fun day() = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
  fun prefs(c: Context) = c.getSharedPreferences("reading-time", Context.MODE_PRIVATE)

  @Synchronized fun add(c: Context, listening: Boolean, duration: Long) {
    if (duration !in 1..30000) return
    val p = prefs(c)
    val kind = if (listening) "listen" else "read"
    val date = day()
    val elapsed = if (p.getString("date", "") == date) p.getLong("today", 0) else 0
    p.edit().putLong(kind, p.getLong(kind, 0) + duration)
      .putString("date", date).putLong("today", elapsed + duration).apply()
  }

  fun today(c: Context): Long {
    val p = prefs(c)
    return if (p.getString("date", "") == day()) p.getLong("today", 0L) else 0L
  }
}
