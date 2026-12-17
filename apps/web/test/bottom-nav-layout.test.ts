import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const styles = readFileSync(resolve(__dirname, '../src/styles.css'), 'utf8');

describe('bottom navigation layout contract', () => {
  it('keeps the pill, calendar reserve and active indicator clear of the safe area', () => {
    expect(styles).toMatch(
      /\.sol-bottom-nav\s*\{[^}]*bottom:\s*calc\(16px \+ env\(safe-area-inset-bottom/,
    );
    expect(styles).toMatch(
      /\.sol-main\s*\{[^}]*padding-bottom:\s*calc\(128px \+ env\(safe-area-inset-bottom/,
    );
    expect(styles).toMatch(/\.sol-cal-layout--pinned\s*\{[^}]*height:\s*calc\(100dvh - 128px/);
    expect(styles).toMatch(/\.sol-cal-layout--pinned\s*\{[^}]*var\(--sol-cal-offset, 0px\)/);
    expect(styles).toMatch(
      /\.sol-cal-layout--pinned \.sol-cal-body\s*\{[^}]*padding-bottom:\s*calc\(24px \+ env\(safe-area-inset-bottom/,
    );
    expect(styles).toMatch(/\.sol-nav-swipe-indicator\s*\{[^}]*bottom:\s*6px/);
    expect(styles).toMatch(/\.sol-nav-center\s*\{[^}]*margin-top:\s*-36px/);
    expect(styles).toMatch(
      /\.sol-undo-toast\s*\{[^}]*bottom:\s*calc\(116px \+ env\(safe-area-inset-bottom/,
    );
    expect(styles).toMatch(
      /\.sol-fab\s*\{[^}]*bottom:\s*calc\(106px \+ env\(safe-area-inset-bottom/,
    );
  });

  it('anchors the Equipos lock badge to its icon wrapper', () => {
    expect(styles).toMatch(/\.sol-nav-icon-wrap\s*\{[^}]*position:\s*relative;/);
    expect(styles).toMatch(/\.sol-nav-lock-badge\s*\{[^}]*right:\s*-5px;/);
  });
});
