import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { Slider } from '@/studio/Slider.web';

describe('web Slider', () => {
  it('renders a controlled range input and reports numeric changes', async () => {
    const onChange = jest.fn();
    const props = { label: 'Scale', min: 10, max: 30, value: 15, display: '15', onChange };
    const { root, rerender } = await render(<Slider {...props} />);
    const input = root!.queryAll((node) => node.type === 'input')[0];

    expect(input.props.type).toBe('range');
    expect(input.props.min).toBe(10);
    expect(input.props.max).toBe(30);
    expect(input.props.value).toBe(15);

    await fireEvent(input, 'change', { target: { value: '22' } });
    expect(onChange).toHaveBeenCalledWith(22);
    expect(input.props.value).toBe(15);

    await rerender(<Slider {...props} value={25} />);
    expect(input.props.value).toBe(25);
  });
});
