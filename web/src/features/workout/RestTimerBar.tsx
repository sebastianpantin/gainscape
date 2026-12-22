import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { REST_STEP_S, restClock, restLeftFraction, restView } from '../../lib/workout/rest-timer-rules.ts';
import { type LifterMoment, lifterMoment } from './rest-lifter-rules.ts';
import type { RestTimerControls } from './use-rest-timer.ts';

const TICK_MS = 250;
const WITH_REST_TIMER = 'with-rest-timer';

interface RestTimerBarProps extends RestTimerControls {
  focusAfterStop: () => HTMLElement | null;
  focusFallback: RefObject<HTMLElement | null>;
  lifter?: (moment: LifterMoment) => ReactNode;
  prompt?: (moveFocusOn: () => void) => ReactNode;
}

export function RestTimerBar({
  timer,
  changedAt,
  adjust,
  stop,
  focusAfterStop,
  focusFallback,
  lifter,
  prompt,
}: RestTimerBarProps) {
  const [tickedAt, setTickedAt] = useState(() => Date.now());
  const [keepsRemove, setKeepsRemove] = useState(false);
  const now = Math.max(tickedAt, changedAt);
  const view = restView(timer, now);
  const showing = view.kind !== 'idle';
  const section = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const finishBar = section.current?.parentElement;
    if (!showing || !finishBar) return;
    finishBar.classList.add(WITH_REST_TIMER);
    return () => finishBar.classList.remove(WITH_REST_TIMER);
  }, [showing]);

  useEffect(() => {
    if (!showing) return;
    const ticker = setInterval(() => setTickedAt(Date.now()), TICK_MS);
    return () => clearInterval(ticker);
  }, [showing]);

  if (view.kind === 'idle') return null;
  const resting = view.kind === 'resting';
  const moveFocusOn = () => {
    const next = focusAfterStop();
    if (next) next.focus();
    else focusFallback.current?.focus();
  };
  const stopAndFocus = () => {
    setKeepsRemove(false);
    stop();
    moveFocusOn();
  };
  const leftFraction = resting ? restLeftFraction(timer, now) : 1;
  return (
    <>
      {prompt?.(moveFocusOn)}
      <section ref={section} className={resting ? 'rest-timer' : 'rest-timer over'} aria-label="Rest timer">
        <span className="visually-hidden" role="status">
          {resting ? '' : 'Rest over'}
        </span>
        {timer && lifter?.(lifterMoment(timer, now))}
        {resting ? (
          <span className="rest-reading" key="resting">
            <span className="rest-label">Rest</span>
            <span className="rest-clock" role="timer" aria-label="Rest remaining">
              {restClock(view.remainingS)}
            </span>
          </span>
        ) : (
          <span className="rest-reading" key="over">
            <span className="rest-clock" role="timer" aria-label="Rest over by">
              +{restClock(view.overS)}
            </span>
          </span>
        )}
        {leftFraction !== null && (
          <span className="rest-progress" aria-hidden="true">
            <span style={{ transform: `translateX(${leftFraction * 100}%)` }} />
          </span>
        )}
        {(resting || keepsRemove) && (
          <button
            className="button icon"
            type="button"
            aria-label={`Remove ${REST_STEP_S} seconds`}
            aria-disabled={!resting}
            onFocus={() => setKeepsRemove(true)}
            onBlur={() => {
              if (resting) setKeepsRemove(false);
            }}
            onClick={() => {
              if (resting) adjust(-REST_STEP_S);
            }}
          >
            −{REST_STEP_S}
          </button>
        )}
        <button
          className="button icon"
          type="button"
          aria-label={`Add ${REST_STEP_S} seconds`}
          onClick={() => {
            setKeepsRemove(false);
            adjust(REST_STEP_S);
          }}
        >
          +{REST_STEP_S}
        </button>
        <button className="button" type="button" onClick={stopAndFocus}>
          {resting ? (
            <>
              Skip<span className="visually-hidden"> rest</span>
            </>
          ) : (
            'Dismiss'
          )}
        </button>
      </section>
    </>
  );
}
