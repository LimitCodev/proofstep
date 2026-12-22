// How the tests of Check a rewrite find things on the screen.
import { fireEvent, screen } from '@testing-library/react';

export const left = () => screen.getByRole('region', { name: 'Original' }), right = () => screen.getByRole('region', { name: 'Rewrite' });
export const answer = () => screen.queryByRole('region', { name: 'Answer' });
export const paste = (side: 'Original' | 'Rewrite', v: unknown) => fireEvent.change(screen.getByRole('textbox', { name: `${side} rule as JSON` }), { target: { value: typeof v === 'string' ? v : JSON.stringify(v) } });
export const headline = (name: string) => screen.findByRole('heading', { level: 2, name });
