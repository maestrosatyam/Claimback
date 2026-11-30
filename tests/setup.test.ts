import { describe, it, expect } from 'vitest';
import { diagnose, launchCommand, parseUa, SWITCHES } from '../src/ui/setupLogic';

const CHROME_LINUX = 'Mozilla/5.0 (X11; Ubuntu; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const CHROME_OLD = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const FIREFOX = 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';
const EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0';
const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';

describe('on-device AI setup diagnosis', () => {
  it('parses browsers and systems', () => {
    expect(parseUa(CHROME_LINUX)).toMatchObject({ browser: 'chrome', os: 'linux', chromeMajor: 157, mobile: false });
    expect(parseUa(EDGE).browser).toBe('edge'); expect(parseUa(FIREFOX).browser).toBe('firefox'); expect(parseUa(SAFARI).browser).toBe('safari'); expect(parseUa(ANDROID)).toMatchObject({ os: 'android', mobile: true });
    expect(parseUa(CHROME_LINUX, true).browser).toBe('brave');
  });
  it('picks the right plan for each situation (including the reporter\'s: Chrome 157, API present, "unavailable")', () => {
    expect(diagnose(CHROME_LINUX, true, 'available').plan).toBe('ready');
    expect(diagnose(CHROME_LINUX, true, 'downloadable').plan).toBe('download');
    expect(diagnose(CHROME_LINUX, true, 'downloading').plan).toBe('downloading');
    expect(diagnose(CHROME_LINUX, true, 'unavailable').plan).toBe('flags');
    expect(diagnose(CHROME_LINUX, false, 'unavailable').plan).toBe('flags');
    expect(diagnose(CHROME_OLD, false, 'unavailable').plan).toBe('update');
    expect(diagnose(FIREFOX, false, 'unavailable').plan).toBe('switch'); expect(diagnose(SAFARI, false, 'unavailable').plan).toBe('switch');
    expect(diagnose(ANDROID, true, 'unavailable').plan).toBe('cloud_only');
    expect(diagnose(EDGE, true, 'unavailable').headline).toMatch(/Edge/); expect(diagnose(CHROME_LINUX, true, 'unknown').plan).toBe('checking');
  });
  it('launch commands exist for desktop systems, carry the switches and the app URL, and not for phones', () => {
    for (const os of ['linux', 'mac', 'windows'] as const) { const c = launchCommand(os, 'https://example.invalid/')!; expect(c.cmd).toContain(SWITCHES); expect(c.cmd).toContain('https://example.invalid/'); expect(c.cmd).toContain('--user-data-dir'); }
    expect(launchCommand('android', 'x')).toBeNull();
  });
});
