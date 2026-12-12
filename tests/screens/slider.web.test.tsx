import React from 'react';
import { render, fireEvent } from '@testing-library/react';
import { Slider as SliderWeb } from '../../src/studio/Slider.web';

describe('Slider Web', () => {
  it('renders with initial value', () => {
    const { container } = render(
      <SliderWeb
        label="Volume"
        min={0}
        max={100}
        value={50}
        display="50"
        onChange={(v) => {}}
      />
    );
    expect(container.querySelector('label').textContent).toBe('Volume');
    expect(container.querySelector('input').value).toBe('50');
  });

  it('calls onChange with numeric values on change', () => {
    const onChangeMock = jest.fn();
    const { container } = render(
      <SliderWeb
        label="Volume"
        min={0}
        max={100}
        value={50}
        display="50"
        onChange={onChangeMock}
      />
    );

    const input = container.querySelector('input');
    fireEvent.change(input, { target: { value: '75' } });
    
    expect(onChangeMock).toHaveBeenCalledWith(75);
  });

  it('reflects value prop change in input', () => {
    const { container, rerender } = render(
      <SliderWeb
        label="Volume"
        min={0}
        max={100}
        value={50}
        display="50"
        onChange={(v) => {}}
      />
    );

    const input = container.querySelector('input');
    expect(input.value).toBe('50');

    rerender(
      <SliderWeb
        label="Volume"
        min={0}
        max={100}
        value={80}
        display="80"
        onChange={(v) => {}}
      />
    );

    expect(input.value).toBe('80');
  });
});
