import { expect } from 'vitest';
import * as matchers from '@testing-library/jest-dom/matchers';

expect.extend(matchers);

// jsdom doesn't provide `self` for service worker tests
if (typeof globalThis.self === 'undefined') {
  globalThis.self = globalThis;
}
