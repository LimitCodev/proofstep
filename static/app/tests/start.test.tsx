import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { jsonFile, open } from './helpers';

it('moves the focus to the title of each screen', async () => {
  const { user } = await open('Check a rewrite');
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1, name: 'Check a rewrite' }));
  await user.click(screen.getByRole('button', { name: 'Back' }));
  expect(document.activeElement).toBe(screen.getByRole('heading', { level: 1 }));
});

describe('Start', () => {
  it.each([
    ['{', "This file isn't valid JSON."], ['{"a":1}', "This file isn't an automation export."], ['{"rules":[]}', 'This export has no rules.'],
    [`{"trigger":{"type":"a"},"components":[],"components":[1]}`, 'has the same key twice'],
    [`{"trigger":{},"components":[${'['.repeat(20000)}${']'.repeat(20000)}]}`, 'nested too deeply'],
    [`"${'x'.repeat(5 * 1024 * 1024)}"`, 'This file is over 5 MB.'],
  ])('explains a bad file (%#)', async (text, message) => {
    const { user } = await open();
    await user.upload(screen.getByLabelText('Choose file'), jsonFile(text));
    expect((await screen.findByRole('alert')).textContent).toContain(message);
  });
});
