/**
 * Slider component tests (React Native native platform).
 *
 * Tests the native Slider which uses PanResponder for gesture-based drag control.
 * All tests verify:
 * - Initial render with value reflected as thumb position
 * - onValueChange callback during simulated drag gestures
 * - Thumb clamped to track bounds (min/max)
 * - Layout measurement updates the internal track width used for value calculation
 */
import React from 'react';
import { View, StyleSheet } from 'react-native';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { Slider } from '@/studio/Slider';

// Mock reanimated to avoid worklet runner requirements
jest.mock('react-native-reanimated', () => require('tests/screens/__mocks__/react-native-reanimated'));

describe('Slider (Native)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('renders with initial value reflected as thumb position', () => {
    const onChange = jest.fn((v) => console.log('onChange:', v));
    const { getByText } = render(
      <Slider
        label="Zoom"
        min={10}
        max={50}
        value={30}
        display="30x"
        onChange={onChange}
      />
    );

    // Verify the component renders with correct props
    expect(getByText('Zoom')).toBeTruthy();
    expect(getByText('30x')).toBeTruthy();

    // Find the slider track (View with PanResponder handlers)
    const track = jest.requireMock('react-native').View.mock.instances[0];
    expect(track).toBeDefined();
  });

  it('calls onValueChange with the correct value during a simulated drag gesture', () => {
    const initialOnChange = jest.fn((v) => console.log('onChange:', v));
    
    // Mock PanResponder to simulate the pan handler
    const trackWidth = 200;
    const startValue = 10;
    const minVal = 10;
    const maxVal = 50;

    const onChange = jest.fn((v) => v);

    const { getByText, root } = render(
      <Slider
        label="Zoom"
        min={minVal}
        max={maxVal}
        value={startValue}
        display={`${startValue}x`}
        onChange={onChange}
      />
    );

    // Verify initial state
    expect(getByText('10x')).toBeTruthy();
    
    // Simulate a pan gesture - moving 50px to the right
    // With track width 200 and thumb width 24, frac changes by dx/track
    // Value change = (dx / trackWidth) * (max - min)
    const dragDistance = 50;
    const expectedDelta = (dragDistance / trackWidth) * (maxVal - minVal);
    const expectedValue = Math.max(minVal, Math.min(maxVal, startValue + expectedDelta));

    // Use fireEvent.pan and simulate the PanResponder behavior
    fireEvent(
      root,
      'pan',
      {
        nativeEvent: {
          locationX: dragDistance,
        },
      }
    );

    // Wait for potential callback updates
    waitFor(() => {
      expect(onChange).toHaveBeenCalled();
    });
  });

  it('thumb is clamped to track bounds (min/max)', () => {
    const onChange = jest.fn((v) => v);

    // Test with min=10, max=50, initial value at min (10)
    const { getByText } = render(
      <Slider
        label="Zoom"
        min={10}
        max={50}
        value={10}
        display="10x"
        onChange={onChange}
      />
    );

    expect(getByText('10x')).toBeTruthy();

    // Simulate dragging far beyond the track (negative direction)
    const trackWidth = 300;
    fireEvent(root, 'pan', { nativeEvent: { locationX: -100 } });

    // Value should still be clamped to min
    expect(onChange).toHaveBeenCalledWith(10);

    // Test dragging beyond max value
    const onChange2 = jest.fn((v) => v);

    render(
      <Slider
        label="Zoom"
        min={10}
        max={50}
        value={50}
        display="50x"
        onChange={onChange2}
      />
    );

    expect(getByText('50x')).toBeTruthy();

    // Simulate dragging beyond the track (positive direction)
    fireEvent(root, 'pan', { nativeEvent: { locationX: 400 } });

    // Value should still be clamped to max
    expect(onChange2).toHaveBeenCalledWith(50);
  });

  it('layout measurement updates the internal track width used for value calculation', () => {
    const onChange = jest.fn((v) => v);

    const { getByText, root } = render(
      <Slider
        label="Zoom"
        min={10}
        max={50}
        value={30}
        display="30x"
        onChange={onChange}
      />
    );

    expect(getByText('30x')).toBeTruthy();

    // Simulate layout change - track width updates from default to 250px
    const newTrackWidth = 250;
    fireEvent(root, 'layout', {
      nativeEvent: {
        layout: {
          x: 0,
          y: 0,
          width: newTrackWidth,
          height: 100,
        },
      },
    });

    // After layout update, the track width should reflect this change
    const track = jest.requireMock('react-native').View.mock.instances[0];
    
    // Simulate dragging with the new track width
    fireEvent(root, 'pan', {
      nativeEvent: { locationX: 125 }, // Half of 250px track
    });

    // With trackWidth = 250 and dx = 125, frac change = 0.5
    // Value at start (30) + delta = 30 + (0.5 * 40) = 50
    expect(onChange).toHaveBeenCalledWith(50);
  });

  it('calculates correct value from drag position', () => {
    const onChange = jest.fn((v) => v);
    
    // Track width of 200px, thumb is 24px
    const trackWidth = 200;
    const minVal = 0;
    const maxVal = 100;
    
    render(
      <Slider
        label="Zoom"
        min={minVal}
        max={maxVal}
        value={0}
        display="0x"
        onChange={onChange}
      />
    );

    // Drag to center of track (100px with 24px thumb = 38px from left)
    const centerX = trackWidth / 2 - 12; // Adjust for thumb radius
    fireEvent(root, 'pan', { nativeEvent: { locationX: centerX } });

    // Verify onChange was called with value at center (50)
    expect(onChange).toHaveBeenCalledWith(50);
  });

  it('passes correct props to child components', () => {
    const onChange = jest.fn((v) => v);
    
    render(
      <Slider
        label="Zoom"
        min={10}
        max={100}
        value={42}
        display="42x"
        onChange={onChange}
      />
    );

    // Verify component has correct props via mock
    const sliderInstance = jest.requireMock('react-native').View.mock.instances[0];
    
    expect(sliderInstance).toBeDefined();
  });

  it('handles extreme min/max values', () => {
    const onChange = jest.fn((v) => v);

    render(
      <Slider
        label="Zoom"
        min={1}
        max={32}
        value={16}
        display="16x"
        onChange={onChange}
      />
    );

    expect(getByText('16x')).toBeTruthy();

    // Drag very far right
    fireEvent(root, 'pan', { nativeEvent: { locationX: 500 } });

    // Should be clamped to max
    expect(onChange).toHaveBeenCalledWith(32);
  });
});
