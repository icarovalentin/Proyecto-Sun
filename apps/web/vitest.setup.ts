import { cleanup } from '@testing-library/react';
import { afterEach, expect } from 'vitest';
import * as matchers from '@testing-library/jest-dom/matchers';

expect.extend(matchers);

afterEach(() => {
  if (typeof document !== 'undefined') {
    cleanup();
  }
});

// jsdom doesn't provide `self` for service worker tests
if (typeof globalThis.self === 'undefined') {
  globalThis.self = globalThis;
}
