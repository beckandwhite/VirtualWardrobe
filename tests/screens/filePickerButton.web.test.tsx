/**
 * FilePickerButton (web) label/input tests (#261).
 *
 * Imports the real web variant explicitly (following slider.web.test.tsx):
 * the test renderer exposes the host <label>/<input> nodes, which we query
 * and drive with RNTL events — no DOM library or browser required. Covers the
 * label↔input ID association, the file-input contract, disabled rendering,
 * and the change handler's first-file object-URL delivery plus value reset.
 */
import React from 'react';
import { File } from 'node:buffer';
import { fireEvent, render, type RenderResult } from '@testing-library/react-native';
import { FilePickerButton } from '../../src/capture/FilePickerButton.web';

describe('FilePickerButton (web)', () => {
  const createObjectURLDescriptor = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');

  afterEach(() => {
    jest.restoreAllMocks();
    if (createObjectURLDescriptor) {
      Object.defineProperty(URL, 'createObjectURL', createObjectURLDescriptor);
    } else {
      delete (URL as { createObjectURL?: typeof URL.createObjectURL }).createObjectURL;
    }
  });

  function stubCreateObjectURL(uri: string) {
    const createObjectURL = jest.fn().mockReturnValue(uri);
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    return createObjectURL;
  }

  function queryLabelAndInput(root: NonNullable<RenderResult['root']>) {
    const label = root.queryAll((node) => node.type === 'label')[0];
    const input = root.queryAll((node) => node.type === 'input')[0];
    return { label, input };
  }

  it('associates the covering label with the hidden file input via a generated id', async () => {
    const { root } = await render(
      <FilePickerButton onPick={jest.fn()}>Pick image</FilePickerButton>,
    );
    const { label, input } = queryLabelAndInput(root!);

    expect(label).toBeTruthy();
    expect(input).toBeTruthy();
    expect(input.props.type).toBe('file');
    expect(input.props.accept).toBe('image/*');
    expect(label.props.htmlFor).toBe(input.props.id);
    expect(label.props.htmlFor).toBeTruthy();
  });

  it('drops the label association and disables the input when disabled', async () => {
    const { root } = await render(
      <FilePickerButton onPick={jest.fn()} disabled>
        Pick image
      </FilePickerButton>,
    );
    const { label, input } = queryLabelAndInput(root!);

    expect(label.props.htmlFor).toBeUndefined();
    expect(input.props.disabled).toBe(true);
  });

  it('delivers the first selected file as an object URL and resets the input value', async () => {
    const createObjectURL = stubCreateObjectURL('blob:photo');
    const onPick = jest.fn();
    const { root } = await render(
      <FilePickerButton onPick={onPick}>Pick image</FilePickerButton>,
    );
    const { input } = queryLabelAndInput(root!);
    const file = new File(['image data'], 'photo.png', { type: 'image/png' });
    const target = { files: [file], value: 'C:\\fakepath\\photo.png' };

    await fireEvent(input, 'change', { target });

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledWith(file);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith('blob:photo');
    // Resetting lets the user pick the very same file again.
    expect(target.value).toBe('');
  });

  it('uses only the first file when several are selected', async () => {
    const createObjectURL = jest
      .fn()
      .mockImplementation((file: File) => `blob:${file.name}`);
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    const onPick = jest.fn();
    const { root } = await render(
      <FilePickerButton onPick={onPick}>Pick image</FilePickerButton>,
    );
    const { input } = queryLabelAndInput(root!);
    const first = new File(['a'], 'first.png', { type: 'image/png' });
    const second = new File(['b'], 'second.png', { type: 'image/png' });

    await fireEvent(input, 'change', { target: { files: [first, second], value: '' } });

    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledWith(first);
    expect(onPick).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenCalledWith('blob:first.png');
  });

  it('ignores a change with no selected files and still resets the value', async () => {
    const createObjectURL = stubCreateObjectURL('blob:photo');
    const onPick = jest.fn();
    const { root } = await render(
      <FilePickerButton onPick={onPick}>Pick image</FilePickerButton>,
    );
    const { input } = queryLabelAndInput(root!);
    const target = { files: [], value: 'C:\\fakepath\\photo.png' };

    await fireEvent(input, 'change', { target });

    expect(createObjectURL).not.toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
    expect(target.value).toBe('');
  });

  it('ignores a change with null files and still resets the value', async () => {
    const createObjectURL = stubCreateObjectURL('blob:photo');
    const onPick = jest.fn();
    const { root } = await render(
      <FilePickerButton onPick={onPick}>Pick image</FilePickerButton>,
    );
    const { input } = queryLabelAndInput(root!);
    const target = { files: null, value: '' };

    await fireEvent(input, 'change', { target });

    expect(createObjectURL).not.toHaveBeenCalled();
    expect(onPick).not.toHaveBeenCalled();
    expect(target.value).toBe('');
  });
});