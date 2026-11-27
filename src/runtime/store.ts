import { useSyncExternalStore } from 'react';

/**
 * A minimal external store (getState / setState / subscribe) for the dev host's shared state: location, side
 * panel, sidebar, theme, titles. Components read it through useStore with a selector so they only re-render when
 * the selected slice changes (Object.is).
 */
export interface Store<T> {
    get(): T;
    set(next: T | ((prev: T) => T)): void;
    subscribe(fn: () => void): () => void;
}

/** Creates a store with an initial value. */
export function createStore<T>(initial: T): Store<T> {
    let state = initial;
    const subs = new Set<() => void>();
    return {
        get: () => state,
        set(next) {
            const v = typeof next === 'function' ? (next as (p: T) => T)(state) : next;
            if (Object.is(v, state)) return;
            state = v;
            for (const fn of Array.from(subs)) fn();
        },
        subscribe(fn) {
            subs.add(fn);
            return () => subs.delete(fn);
        },
    };
}

/**
 * Reads a store slice; re-renders the caller when the slice changes.
 * @param store the store
 * @param select picks the slice (must return a stable value for unchanged state)
 */
export function useStore<T, S>(store: Store<T>, select: (s: T) => S): S {
    return useSyncExternalStore(
        store.subscribe,
        () => select(store.get()),
        () => select(store.get())
    );
}
