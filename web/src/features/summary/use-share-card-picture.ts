import { type RefObject, useEffect, useRef, useState } from 'react';
import type { ShareCardModel } from './share-card-rules.ts';

export type ShareCardPicture = { kind: 'drawing' } | { kind: 'ready'; png: Blob } | { kind: 'failed' };

interface Drawn {
  key: string;
  picture: ShareCardPicture;
}

const DRAWING: ShareCardPicture = { kind: 'drawing' };

export function useShareCardPicture(model: ShareCardModel | null): {
  canvas: RefObject<HTMLCanvasElement | null>;
  picture: ShareCardPicture;
  redraw: () => void;
} {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState<Drawn | null>(null);
  const [attempt, setAttempt] = useState(0);
  const modelJson = model && JSON.stringify(model);
  const key = `${attempt}:${modelJson}`;

  useEffect(() => {
    const target = canvas.current;
    if (modelJson === null || target === null) return;
    const drawing = new AbortController();
    const finish = (picture: ShareCardPicture) => {
      if (!drawing.signal.aborted) setDrawn({ key, picture });
    };
    void import('./share-card-canvas.ts')
      .then(({ drawShareCard }) => drawShareCard(target, JSON.parse(modelJson) as ShareCardModel, drawing.signal))
      .then(
        (png) => finish({ kind: 'ready', png }),
        () => finish({ kind: 'failed' }),
      );
    return () => drawing.abort();
  }, [key, modelJson]);

  return {
    canvas,
    picture: drawn?.key === key ? drawn.picture : DRAWING,
    redraw: () => setAttempt((previous) => previous + 1),
  };
}
