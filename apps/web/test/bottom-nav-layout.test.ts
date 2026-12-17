import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(resolve(__dirname, '../src/styles.css'), 'utf8');

describe('bottom navigation layout contract', () => {
  it('keeps the pill, calendar reserve and active indicator clear of the safe area', () => {
    expect(styles).toMatch(
      /\.sol-bottom-nav[\s\S]*?bottom:\s*calc\(16px \+ env\(safe-area-inset-bottom/,
    );
    expect(styles).toMatch(
      /\.sol-main[\s\S]*?padding-bottom:\s*calc\(128px \+ env\(safe-area-inset-bottom/,
    );
    expect(styles).toMatch(/\.sol-cal-layout--pinned[\s\S]*?height:\s*calc\(100dvh - 128px/);
    expect(styles).toMatch(
      /\.sol-cal-layout--pinned \.sol-cal-body[\s\S]*?padding-bottom:\s*calc\(24px \+ env\(safe-area-inset-bottom/,
    );
    expect(styles).toMatch(/\.sol-nav-swipe-indicator[\s\S]*?bottom:\s*6px/);
  });

  it('anchors the Equipos lock badge to its icon wrapper', () => {
    expect(styles).toMatch(/\.sol-nav-icon-wrap\s*\{[\s\S]*?position:\s*relative;/);
    expect(styles).toMatch(/\.sol-nav-lock-badge\s*\{[\s\S]*?right:\s*-5px;/);
  });
});
