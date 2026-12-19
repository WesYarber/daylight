/**
 * Zero-cost runtime polyfills & CSS feature detection for older iPadOS / iOS 12.5 Safari.
 * On modern browsers every check short-circuits immediately with zero overhead.
 */

// globalThis (iOS 12.1+)
if (typeof globalThis === 'undefined') {
  (window as unknown as Record<string, unknown>).globalThis = window;
}

// queueMicrotask (iOS 12.1+ — used by React 19 scheduler)
if (typeof window.queueMicrotask !== 'function') {
  window.queueMicrotask = (cb: VoidFunction) => {
    Promise.resolve()
      .then(cb)
      .catch((err) => {
        setTimeout(() => {
          throw err;
        }, 0);
      });
  };
}

// Object.fromEntries (iOS 12.1+)
if (typeof Object.fromEntries !== 'function') {
  Object.fromEntries = function <T = unknown>(entries: Iterable<readonly [PropertyKey, T]>) {
    const obj: Record<PropertyKey, T> = {};
    for (const [k, v] of entries) {
      obj[k] = v;
    }
    return obj;
  } as typeof Object.fromEntries;
}

// Object.hasOwn (iOS 15.4+)
if (typeof Object.hasOwn !== 'function') {
  Object.hasOwn = (obj: object, prop: PropertyKey) =>
    Object.prototype.hasOwnProperty.call(obj, prop);
}

// Array.prototype.at (iOS 15.4+)
if (typeof Array.prototype.at !== 'function') {
  // eslint-disable-next-line no-extend-native
  Array.prototype.at = function <T>(this: T[], index: number): T | undefined {
    const n = Math.trunc(index) || 0;
    const k = n < 0 ? this.length + n : n;
    return k < 0 || k >= this.length ? undefined : this[k];
  };
}

// String.prototype.replaceAll (iOS 13.1+)
if (typeof String.prototype.replaceAll !== 'function') {
  // eslint-disable-next-line no-extend-native
  String.prototype.replaceAll = function (
    search: string | RegExp,
    replacement: string | ((substring: string, ...args: unknown[]) => string)
  ): string {
    if (search instanceof RegExp) {
      if (!search.global) {
        throw new TypeError('String.prototype.replaceAll called with a non-global RegExp');
      }
      return this.replace(search, replacement as string);
    }
    if (typeof replacement === 'function') {
      const escaped = String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return this.replace(new RegExp(escaped, 'g'), replacement as (s: string) => string);
    }
    return this.split(String(search)).join(String(replacement));
  };
}

// Promise.allSettled (iOS 13+)
if (typeof Promise.allSettled !== 'function') {
  Promise.allSettled = function <T extends readonly unknown[] | []>(values: T) {
    return Promise.all(
      Array.from(values as Iterable<unknown>).map((p) =>
        Promise.resolve(p).then(
          (value) => ({ status: 'fulfilled' as const, value }),
          (reason) => ({ status: 'rejected' as const, reason })
        )
      )
    ) as unknown as Promise<{ -readonly [P in keyof T]: PromiseSettledResult<Awaited<T[P]>> }>;
  };
}

// Detect older Safari missing CSS features (only applies fallback classes on iOS < 15)
if (typeof document !== 'undefined') {
  try {
    // 1. aspect-ratio (iOS 15+)
    if (!window.CSS || !window.CSS.supports || !window.CSS.supports('aspect-ratio', '16 / 9')) {
      document.documentElement.classList.add('no-aspect-ratio');
    }

    // 2. Flexbox gap (iOS 14.5+)
    const flex = document.createElement('div');
    flex.style.display = 'flex';
    flex.style.flexDirection = 'column';
    flex.style.rowGap = '1px';
    flex.appendChild(document.createElement('div'));
    flex.appendChild(document.createElement('div'));
    document.documentElement.appendChild(flex);
    const flexGapSupported = flex.scrollHeight === 1;
    flex.parentNode?.removeChild(flex);
    if (!flexGapSupported) {
      document.documentElement.classList.add('no-flex-gap');
    }
  } catch {
    // ignore
  }
}
