import { type Ref, useId, useState } from 'react';
import { canSharePicture, sharePicture } from '../../lib/platform/share-picture.ts';
import { useToast } from '../../lib/ui/toast.ts';
import { shareCardAlt, shareCardFileName } from './share-card-rules.ts';
import { type ShareCardFacts, useShareCardModel } from './use-share-card-model.ts';
import { useShareCardPicture } from './use-share-card-picture.ts';

const PICTURE_TYPE = 'image/png';

function sharesPictures(): boolean {
  return canSharePicture(navigator, new File(['probe'], 'probe.png', { type: PICTURE_TYPE }));
}

interface ShareCardPanelProps extends ShareCardFacts {
  settled: boolean;
  lootWaiting: boolean;
  headingRef?: Ref<HTMLHeadingElement>;
}

export function ShareCardPanel({ settled, lootWaiting, headingRef, ...facts }: ShareCardPanelProps) {
  const headingId = useId();
  const { showToast } = useToast();
  const [canShare] = useState(sharesPictures);
  const { model, localDate } = useShareCardModel(facts, settled);
  const { canvas, picture, redraw } = useShareCardPicture(model);

  const share = async (png: Blob) => {
    const file = new File([png], shareCardFileName(localDate), { type: PICTURE_TYPE });
    if ((await sharePicture(navigator, file)) === 'downloaded') showToast('Picture saved');
  };

  return (
    <section className="panel stack" aria-labelledby={headingId}>
      <h2 id={headingId} ref={headingRef} tabIndex={-1}>
        Share
      </h2>
      <canvas
        ref={canvas}
        className="share-card"
        role="img"
        aria-label={model ? shareCardAlt(model) : 'Picture of your workout'}
      />
      {lootWaiting && <p className="muted tiny">Open your loot to add the best drop.</p>}
      {picture.kind === 'failed' ? (
        <>
          <p className="problem" role="alert">
            Couldn't draw the picture.
          </p>
          <button type="button" className="button" onClick={redraw}>
            Try again
          </button>
        </>
      ) : (
        <button
          type="button"
          className="button"
          disabled={picture.kind !== 'ready'}
          onClick={() => picture.kind === 'ready' && void share(picture.png)}
        >
          {canShare ? 'Share workout' : 'Save picture'}
        </button>
      )}
    </section>
  );
}
