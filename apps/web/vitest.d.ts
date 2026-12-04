/// <reference types="vitest" />
/// <reference types="@testing-library/jest-dom" />

import { Expect, Equal } from 'vitest';

declare module 'vitest' {
  interface Assertion<T> {
    toBeInTheDocument(): T;
    toHaveTextContent(text: string | RegExp): T;
    toBeDisabled(): T;
    toHaveAttribute(name: string, value?: string): T;
  }
}