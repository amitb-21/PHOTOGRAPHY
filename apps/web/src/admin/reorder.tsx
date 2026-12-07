import { api } from './api';
import { move } from './lib/status';
import { useFeedback } from './ui';

export type ReorderTable = 'categories' | 'stories' | 'photos' | 'videos' | 'testimonials';

/** Apply a new order at once, save it, and put the old one back if saving fails. */
export function useReorder(table: ReorderTable) {
  const { fail, saved } = useFeedback();
  return async <T extends { id: string }>(list: T[], next: T[], apply: (l: T[]) => void, isPublic = true) => {
    if (next === list) return;
    apply(next);
    try {
      await api('POST', '/reorder', { table, ids: next.map((i) => i.id) });
      void saved(isPublic);
    } catch (err) {
      apply(list);
      fail(err);
    }
  };
}

export function MoveButtons<T extends { id: string }>({
  table,
  list,
  index,
  name,
  apply,
}: {
  table: ReorderTable;
  list: T[];
  index: number;
  name: string;
  apply: (l: T[]) => void;
}) {
  const reorder = useReorder(table);
  return (
    <span className="a-moves">
      {([-1, 1] as const).map((step) => (
        <button
          key={step}
          type="button"
          className="a-icon"
          aria-label={`Move ${name} ${step < 0 ? 'up' : 'down'}`}
          // aria-disabled, not disabled: the button keeps focus when the item reaches the end
          aria-disabled={step < 0 ? index === 0 : index === list.length - 1}
          onClick={() => void reorder(list, move(list, index, index + step), apply)}
        >
          {step < 0 ? '↑' : '↓'}
        </button>
      ))}
    </span>
  );
}
