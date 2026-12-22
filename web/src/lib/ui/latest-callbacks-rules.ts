type Callbacks<Named> = { [Name in keyof Named]: (...args: never[]) => unknown };

export function latestCallbacks<Named extends Callbacks<Named>>(initial: Named) {
  let latest = initial;
  const names = Object.keys(initial) as (keyof Named)[];
  const stable = Object.fromEntries(
    names.map((name) => [name, (...args: never[]) => latest[name](...args)]),
  ) as unknown as Named;
  return {
    stable,
    replace: (next: Named) => {
      latest = next;
    },
  };
}
