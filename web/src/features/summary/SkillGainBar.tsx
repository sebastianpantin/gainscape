import { levelProgress } from '@domain/index.ts';
import type { LevelUp } from '@domain/types.ts';
import { type CSSProperties, useState } from 'react';
import { type BarRolls, gainBarLabel, xpToNextLevelText } from './reveal-rules.ts';

const MS_PER_SECOND = 1000;

function percent(fraction: number): string {
  return `${(Math.min(1, Math.max(0, fraction)) * 100).toFixed(1)}%`;
}

function during({ startS, lengthS }: { startS: number; lengthS: number }): CSSProperties {
  return { animationDelay: `${startS}s`, animationDuration: `${lengthS}s` };
}

export function LevelTick({ levelUp, rolls }: { levelUp: LevelUp; rolls: BarRolls }) {
  return (
    <span className="accent-text tiny level-tick">
      <span className="level-tick-final" style={{ animationDelay: `${rolls.last.startS}s` }}>
        lvl {levelUp.to} ▲
      </span>
      {rolls.full.map((roll, index) => (
        <span
          key={roll.level}
          className={index === 0 ? 'level-tick-step first' : 'level-tick-step'}
          aria-hidden="true"
          style={during(roll)}
        >
          lvl {roll.level}
        </span>
      ))}
    </span>
  );
}

interface SkillGainBarProps {
  skillName: string;
  xpAfter: number;
  gain: number;
  rolls: BarRolls;
  revealStartedAtMs: number;
}

export function SkillGainBar({ skillName, xpAfter, gain, rolls, revealStartedAtMs }: SkillGainBarProps) {
  const [lateS] = useState(() => (performance.now() - revealStartedAtMs) / MS_PER_SECOND);
  const after = levelProgress(xpAfter);
  const before = levelProgress(Math.max(0, xpAfter - gain));
  const rollsOver = rolls.full.length > 0;
  const startFraction = before.level < after.level && !rollsOver ? 0 : before.fractionToNextLevel;
  const lastFrom = rollsOver ? 0 : startFraction;
  const inStep = (roll: { startS: number; lengthS: number }) => during({ ...roll, startS: roll.startS - lateS });
  return (
    <>
      <div className="meter" role="img" aria-label={gainBarLabel(skillName, xpAfter)}>
        <div
          className={rollsOver ? 'gain-before rolled' : 'gain-before'}
          style={{ width: percent(startFraction), ...(rollsOver && inStep(rolls.full[0])) }}
        />
        {rolls.full.map((roll, index) => {
          const from = index === 0 ? startFraction : 0;
          return (
            <div key={roll.level} className="gain-roll-track" aria-hidden="true">
              <div className="gain-roll" style={{ left: percent(from), width: percent(1 - from), ...inStep(roll) }} />
              <div className="gain-roll-flash" style={inStep(roll)} />
            </div>
          );
        })}
        <div
          className="gain-added"
          style={{
            left: percent(lastFrom),
            width: percent(after.fractionToNextLevel - lastFrom),
            ...inStep(rolls.last),
          }}
        />
      </div>
      <span className="muted tiny" aria-hidden="true">
        {xpToNextLevelText(xpAfter)}
      </span>
    </>
  );
}
