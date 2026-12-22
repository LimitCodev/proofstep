// How the tests of Results open the samples and wait for the answers.
import { screen } from '@testing-library/react';

export const samples = 'Try it with sample rules', ready = () => screen.findByRole('button', { name: 'Prepare download' });
