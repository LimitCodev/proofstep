import { useState } from 'react';
import samples from '../../../fixtures/sample-export.json?raw';
import { Vault } from '../../../shared/envelope';
import { Check, emptySide, type Sides } from './Check';
import { start } from './copy/start';
import { readText, type Source } from './read';
import { Results } from './Results';
import { Start } from './Start';

export type File_ = { name: string; sample: boolean; source: Source };
type Screen = { at: 'start' } | { at: 'check' } | { at: 'results'; file: File_ };

export function App() {
  const [vault] = useState(() => new Vault()); // one for the whole session: the same secret always gets the same mark
  const [screen, go] = useState<Screen>({ at: 'start' });
  const [moved, setMoved] = useState(false);
  const [sides, setSides] = useState<Sides>({ before: emptySide, after: emptySide });
  const to = (s: Screen) => { setMoved(true); go(s); };
  const openSamples = () => {
    const r = readText(samples);
    if (r.ok) to({ at: 'results', file: { name: start.sampleFile, sample: true, source: r.source } });
  };
  return (
    <main className="mx-auto max-w-page px-4 py-6 md:px-8 md:py-8">
      {screen.at === 'start' && <Start focus={moved} onCheck={() => to({ at: 'check' })} onSamples={openSamples} onFile={(name, source) => to({ at: 'results', file: { name, sample: false, source } })} />}
      {screen.at === 'check' && <Check vault={vault} sides={sides} setSides={setSides} onBack={() => to({ at: 'start' })} />}
      {screen.at === 'results' && <Results key={screen.file.name} file={screen.file} vault={vault} onBack={() => to({ at: 'start' })} onCheck={() => to({ at: 'check' })} />}
    </main>
  );
}
