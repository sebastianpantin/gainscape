import { shareCardAlt, type ShareCardModel } from '../summary/share-card-rules.ts';
import { useShareCardPicture } from '../summary/use-share-card-picture.ts';
import { SHARE_CARD_SAMPLES } from './share-card-samples.ts';

function SampleShareCard({ name, model }: { name: string; model: ShareCardModel }) {
  const { canvas } = useShareCardPicture(model);
  return (
    <figure className="stack design-scene">
      <canvas ref={canvas} className="share-card" role="img" aria-label={shareCardAlt(model)} />
      <figcaption className="muted tiny">{name}</figcaption>
    </figure>
  );
}

export function SampleShareCards() {
  return SHARE_CARD_SAMPLES.map(({ name, model }) => <SampleShareCard key={name} name={name} model={model} />);
}
