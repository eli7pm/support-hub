// jsdom has no ResizeObserver, and the shadcn checkbox measures itself.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
