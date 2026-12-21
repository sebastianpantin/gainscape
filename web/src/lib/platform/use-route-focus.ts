import { useEffect, useLayoutEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';
import { APP_TITLE, routeTitle } from './route-title-rules.ts';
import { resumesScreen, scrollOnArrival } from './route-scroll-rules.ts';

const SCREEN_WAIT_MS = 3_000;
const LOADED_SCREEN = 'main:not([aria-busy="true"])';
const ROUTE_FOCUS_TARGET = 'route-focus-target';
const SCROLL_REACHED_PX = 1;
const SCROLL_TAKEOVER_EVENTS = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
const entryScroll = new Map<string, number>();
const screenScroll = new Map<string, number>();
const screenHeading = new Map<string, string | null>();

function focusRouteTarget(target: HTMLElement): boolean {
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
  target.classList.add(ROUTE_FOCUS_TARGET);
  target.focus({ preventScroll: true });
  return document.activeElement === target;
}

function hasOpenDialog(): boolean {
  return document.querySelector('dialog[open]') !== null;
}

function screenOwnsFocus(focused: Element | null): boolean {
  return focused !== null && focused !== document.body && focused.closest('main') !== null;
}

function headingText(): string | null {
  return document.querySelector(`${LOADED_SCREEN} h1`)?.textContent ?? null;
}

function moveFocusToScreen(): () => void {
  const focusedAtNavigation = document.activeElement;
  if (hasOpenDialog() || screenOwnsFocus(focusedAtNavigation)) return () => undefined;
  const deadline = performance.now() + SCREEN_WAIT_MS;
  let frame = 0;
  const attempt = () => {
    if (document.activeElement !== focusedAtNavigation || hasOpenDialog()) return;
    const heading = document.querySelector<HTMLElement>(`${LOADED_SCREEN} h1`);
    if (heading && focusRouteTarget(heading)) return;
    if (performance.now() >= deadline) {
      const screen = document.querySelector<HTMLElement>('main');
      if (screen) focusRouteTarget(screen);
      return;
    }
    frame = requestAnimationFrame(attempt);
  };
  frame = requestAnimationFrame(attempt);
  return () => cancelAnimationFrame(frame);
}

function scrollOnceTallEnough(target: number, isAnotherScreen: () => boolean, onSettled: () => void): () => void {
  const deadline = performance.now() + SCREEN_WAIT_MS;
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    for (const event of SCROLL_TAKEOVER_EVENTS) window.removeEventListener(event, settle);
  };
  const settle = () => {
    stop();
    onSettled();
  };
  const attempt = () => {
    if (target > 0 && isAnotherScreen()) {
      window.scrollTo(0, 0);
      return settle();
    }
    window.scrollTo(0, target);
    if (Math.abs(window.scrollY - target) <= SCROLL_REACHED_PX || performance.now() >= deadline) return settle();
    frame = requestAnimationFrame(attempt);
  };
  for (const event of SCROLL_TAKEOVER_EVENTS) window.addEventListener(event, settle, { passive: true });
  attempt();
  return stop;
}

export function useRouteFocusAndTitle(): void {
  const { pathname, key, state } = useLocation();
  const navigationType = useNavigationType();
  const previousPathname = useRef(pathname);
  const shown = useRef({ key, pathname });
  const settling = useRef(false);

  useEffect(() => {
    document.title = routeTitle(pathname);
  }, [pathname]);

  useEffect(() => () => void (document.title = APP_TITLE), []);

  useEffect(() => {
    const rememberScroll = () => {
      if (settling.current) return;
      entryScroll.set(shown.current.key, window.scrollY);
      screenScroll.set(shown.current.pathname, window.scrollY);
      screenHeading.set(shown.current.pathname, headingText());
    };
    window.addEventListener('scroll', rememberScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', rememberScroll);
      screenScroll.clear();
      screenHeading.clear();
    };
  }, []);

  useLayoutEffect(() => {
    shown.current = { key, pathname };
    if (previousPathname.current === pathname) return;
    const target = scrollOnArrival({
      navigationType,
      resumesScreen: resumesScreen(state),
      savedForEntry: entryScroll.get(key),
      savedForScreen: screenScroll.get(pathname),
    });
    if (target === null) return;
    entryScroll.set(key, target);
    screenScroll.set(pathname, target);
    settling.current = true;
    const headingWhenLeft = screenHeading.get(pathname) ?? null;
    const isAnotherScreen = () => {
      const heading = headingText();
      if (heading === null || headingWhenLeft === null || heading === headingWhenLeft) return false;
      entryScroll.set(key, 0);
      screenScroll.set(pathname, 0);
      return true;
    };
    const stop = scrollOnceTallEnough(target, isAnotherScreen, () => (settling.current = false));
    return () => {
      stop();
      settling.current = false;
    };
  }, [key, pathname, navigationType, state]);

  useEffect(() => {
    if (previousPathname.current === pathname) return;
    previousPathname.current = pathname;
    return moveFocusToScreen();
  }, [pathname]);
}
