import { useLayoutEffect, useRef } from 'react';
import { SkillIcon } from '../../components/PixelArt.tsx';

export const XP_DROP_ORIGIN_ID = 'xp-drop-origin';

const FLIGHT_ICON_SIZE = 18;

interface XpFlightProps {
  text: string;
  skillKey: string | null;
}

export function XpFlight({ text, skillKey }: XpFlightProps) {
  const flight = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const element = flight.current;
    const dock = element?.offsetParent?.getBoundingClientRect();
    const origin = document.getElementById(XP_DROP_ORIGIN_ID)?.getBoundingClientRect();
    if (!element || !dock || !origin) return;
    const landingRight = dock.left + element.offsetLeft + element.offsetWidth;
    element.style.setProperty('--flight-x', `${origin.right - landingRight}px`);
    element.style.setProperty('--flight-y', `${origin.top - dock.top - element.offsetTop}px`);
  }, []);

  return (
    <span ref={flight} className="xp-flight" aria-hidden="true">
      {skillKey !== null && <SkillIcon skillKey={skillKey} size={FLIGHT_ICON_SIZE} />}
      {text}
    </span>
  );
}
