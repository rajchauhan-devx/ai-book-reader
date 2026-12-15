/**
 * @format
 */

import React from 'react';
import ReactTestRenderer from 'react-test-renderer';
import App from '../App';
import {preferencesRepository} from '../src/services/preferences';

jest.mock('react-native-safe-area-context', () => {
  const safeArea = jest.requireActual('react-native-safe-area-context');
  const {createElement} = jest.requireActual('react');
  return {
    ...safeArea,
    SafeAreaProvider: (props: object) =>
      createElement(safeArea.SafeAreaProvider, {
        initialMetrics: {
          frame: {x: 0, y: 0, width: 390, height: 844},
          insets: {top: 24, bottom: 20, left: 0, right: 0},
        },
        ...props,
      }),
  };
});

test('renders correctly', async () => {
  let app!: ReactTestRenderer.ReactTestRenderer;
  await ReactTestRenderer.act(async () => {
    app = ReactTestRenderer.create(<App />);
  });
  await ReactTestRenderer.act(async () => { app.unmount(); });
});

test('opens the three library tabs after onboarding', async () => {
  await preferencesRepository.completeOnboarding();
  let app!: ReactTestRenderer.ReactTestRenderer;

  await ReactTestRenderer.act(async () => {
    app = ReactTestRenderer.create(<App />);
  });

  const labels = app.root
    .findAllByProps({accessibilityRole: 'tab'})
    .map(tab => tab.props.accessibilityLabel);
  expect(new Set(labels)).toEqual(new Set(['Library', 'Saved', 'Settings']));

  await ReactTestRenderer.act(async () => {
    app.unmount();
  });
});
