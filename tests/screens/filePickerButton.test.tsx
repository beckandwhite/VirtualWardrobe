/**
 * FilePickerButton (native) interaction tests (#261).
 *
 * The real component renders — only its picker dependency (`./pickImage`) is
 * mocked — so the press → permission-gated pick → onPick wiring is exercised
 * for real: success delivers the URI, cancellation stays silent, and a
 * disabled button never reaches the picker.
 *
 * Mock pattern follows capture.test.tsx: jest.mock() factories are hoisted
 * above the imports, which then fetch references to the mocked instances.
 */
import React from 'react';
import { fireEvent, render, waitFor } from '@testing-library/react-native';

jest.mock('../../src/capture/pickImage', () => ({
  pickImageFromLibrary: jest.fn(),
}));

import { FilePickerButton } from '../../src/capture/FilePickerButton';
import { pickImageFromLibrary } from '../../src/capture/pickImage';

const mockPickImageFromLibrary = pickImageFromLibrary as jest.Mock;

describe('FilePickerButton (native)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('calls onPick once with the picked URI after a successful press', async () => {
    mockPickImageFromLibrary.mockResolvedValue({ uri: 'file:///picked.jpg' });
    const onPick = jest.fn();
    const { getByText } = await render(
      <FilePickerButton onPick={onPick}>Pick image</FilePickerButton>,
    );

    await fireEvent.press(getByText('Pick image'));

    await waitFor(() => expect(onPick).toHaveBeenCalledTimes(1));
    expect(onPick).toHaveBeenCalledWith('file:///picked.jpg');
    expect(mockPickImageFromLibrary).toHaveBeenCalledTimes(1);
  });

  it('does not call onPick when the user cancels the picker', async () => {
    mockPickImageFromLibrary.mockResolvedValue(null);
    const onPick = jest.fn();
    const { getByText } = await render(
      <FilePickerButton onPick={onPick}>Pick image</FilePickerButton>,
    );

    await fireEvent.press(getByText('Pick image'));
    // A macrotask flush runs every pending microtask, so the handler's
    // post-promise branch has definitely settled before we assert silence.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockPickImageFromLibrary).toHaveBeenCalledTimes(1);
    expect(onPick).not.toHaveBeenCalled();
  });

  it('does not pick when the button is disabled', async () => {
    mockPickImageFromLibrary.mockResolvedValue({ uri: 'file:///picked.jpg' });
    const onPick = jest.fn();
    const { getByText } = await render(
      <FilePickerButton onPick={onPick} disabled>
        Pick image
      </FilePickerButton>,
    );

    await fireEvent.press(getByText('Pick image'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(mockPickImageFromLibrary).not.toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
  });
});