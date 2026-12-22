import { Title } from './ui';
import type { File_ } from './App';
import type { Vault } from '../../../shared/envelope';
export function Results(p: { file: File_; vault: Vault; onBack: () => void; onCheck: () => void }) { return <Title>{p.file.name}</Title>; }
