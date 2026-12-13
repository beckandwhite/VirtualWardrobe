import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
import { Slider } from '@/studio/Slider';

const props = {
  label: 'Scale',
  min: 10,
  max: 30,
  value: 15,
  display: '15',
};

function touch(previousX: number, currentX: number, time: number) {
  return {
    touchHistory: {
      numberActiveTouches: 1,
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: time,
      touchBank: [{
        touchActive: true,
        previousPageX: previousX,
        currentPageX: currentX,
        previousPageY: 0,
        currentPageY: 0,
        currentTimeStamp: time,
      }],
    },
  };
}

describe('native Slider', () => {
  it('positions the thumb for the initial value and measured track', async () => {
    const { root, getByText } = await render(<Slider {...props} onChange={jest.fn()} />);
    const track = root!.queryAll((node) => !!node.props.onLayout)[0];

    expect(getByText('Scale')).toBeTruthy();
    expect(getByText('15')).toBeTruthy();
    expect(StyleSheet.flatten(track.children[0].props.style).left).toBe(0);

    await fireEvent(track, 'layout', { nativeEvent: { layout: { width: 224 } } });
    expect(StyleSheet.flatten(track.children[0].props.style).left).toBe(50);
  });

  it('calculates drag values using the latest layout and clamps them to the range', async () => {
    const onChange = jest.fn();
    const { root, rerender } = await render(<Slider {...props} onChange={onChange} />);
    const track = root!.queryAll((node) => !!node.props.onLayout)[0];

    await fireEvent(track, 'layout', { nativeEvent: { layout: { width: 200 } } });
    await fireEvent(track, 'responderGrant', touch(0, 0, 1));
    await fireEvent(track, 'responderMove', touch(0, 50, 2));
    expect(onChange).toHaveBeenLastCalledWith(20);

    await fireEvent(track, 'responderMove', touch(50, 500, 3));
    expect(onChange).toHaveBeenLastCalledWith(30);
    await rerender(<Slider {...props} value={30} onChange={onChange} />);
    expect(StyleSheet.flatten(track.children[0].props.style).left).toBe(176);

    await fireEvent(track, 'layout', { nativeEvent: { layout: { width: 400 } } });
    await fireEvent(track, 'responderGrant', touch(0, 0, 4));
    await fireEvent(track, 'responderMove', touch(0, -100, 5));
    expect(onChange).toHaveBeenLastCalledWith(25);
    await fireEvent(track, 'responderMove', touch(-100, -1000, 6));
    expect(onChange).toHaveBeenLastCalledWith(10);
    await rerender(<Slider {...props} value={10} onChange={onChange} />);
    expect(StyleSheet.flatten(track.children[0].props.style).left).toBe(0);
  });
});
