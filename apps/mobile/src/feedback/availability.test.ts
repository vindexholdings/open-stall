import { createElement, type ComponentType } from 'react';
import { describe, expect, it } from 'vitest';
import { feedbackAvailable, gated } from './availability';

describe('feedbackAvailable', () => {
  it('is on only for the exact value 1', () => {
    expect(feedbackAvailable('1')).toBe(true);
    for (const v of [undefined, '', '0', 'true', 'TRUE', 'live', ' 1', '1 ', 'yes', '01']) expect(feedbackAvailable(v), JSON.stringify(v)).toBe(false);
  });
  it('defaults to off when the build variable is not set', () => {
    // vitest runs without EXPO_PUBLIC_FEEDBACK; the default argument reads it
    expect(process.env.EXPO_PUBLIC_FEEDBACK).toBeUndefined();
    expect(feedbackAvailable()).toBe(false);
  });
});

describe('gated', () => {
  const Inner: ComponentType<{ id: string }> = () => null;
  const Fallback: ComponentType = () => null;

  it('creates the real screen, with its props, only when available', () => {
    const G = gated(Inner, Fallback, () => true) as unknown as (p: { id: string }) => ReturnType<typeof createElement>;
    const el = G({ id: 'x' });
    expect(el.type).toBe(Inner);
    expect(el.props).toEqual({ id: 'x' });
  });
  it('creates only the notice, never the real screen, when not available (so none of its effects or requests can exist)', () => {
    let innerCreated = 0;
    const Counting: ComponentType<{ id: string }> = () => { innerCreated++; return null; };
    const G = gated(Counting, Fallback, () => false) as unknown as (p: { id: string }) => ReturnType<typeof createElement>;
    const el = G({ id: 'x' });
    expect(el.type).toBe(Fallback);
    expect(el.type).not.toBe(Counting);
    expect(innerCreated).toBe(0);
  });
  it('re-reads availability on every render', () => {
    let on = false;
    const G = gated(Inner, Fallback, () => on) as unknown as (p: { id: string }) => ReturnType<typeof createElement>;
    expect(G({ id: '1' }).type).toBe(Fallback);
    on = true;
    expect(G({ id: '1' }).type).toBe(Inner);
  });
});
