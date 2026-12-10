import { ACTIONS, GROUPS } from '../actions';
import { ListPicker } from './ListPicker';

/** All actions by group. `blocked`: types config.toml doesn't allow. */
export function ActionPicker({ value, blocked = [], onPick }: { value?: string; blocked?: string[]; onPick: (type: string) => void }) {
  const groups = GROUPS.map((g) => ({
    label: g,
    items: ACTIONS.filter((a) => a.group === g).map((a) => ({ value: a.type, label: a.label, svg: a.svg, blocked: blocked.includes(a.type) })),
  }));
  return <ListPicker label="Action" empty={{ label: 'None', svg: 'x' }} clearable groups={groups} value={value} onPick={onPick} />;
}
