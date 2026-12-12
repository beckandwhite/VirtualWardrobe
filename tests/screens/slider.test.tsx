import React from 'react';
import { render, fireEvent } from 'react-native-testing-library';
import { Slider as SliderNative } from '../../src/studio/Slider';

describe('Slider Native', () => {
  it('renders with initial value', () => {
    const { toJSON } = render(
      <SliderNative
        label="Volume"
        min={0}
        max={100}
        value={50}
        display="50"
        onChange={(v) => {}}
      />
    );
    expect(toJSON()).toContain('Volume');
    expect(toJSON()).toContain('50');
  });

  it('updates track width on layout', () => {
    const { toJSON } = render(
      <SliderNative
        label="Volume"
        min={0}
        max={100}
        value={50}
        display="50"
        onChange={(v) => {}}
      />
    );
    
    const layoutEvent = {
      nativeEvent: { layout: { width: 1000 } }
    };
    
    fireEvent.layout(toJSON(), layoutEvent);
  });

  it('correctly displays max value', () => {
    const { toJSON } = render(
      <SliderNative
        label="Volume"
        min={0}
        max={100}
        value={100}
        display="100"
        onChange={(v) => {}}
      />
    );
    expect(toJSON()).toContain('100');
  });
});
