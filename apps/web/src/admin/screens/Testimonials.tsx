import { Check, Field, Title } from '../ui';
import { Entries } from './Entries';

type Row = { id: string; name: string; text: string; eventType: string | null; visible: boolean };
type Values = { name: string; text: string; eventType: string; visible: boolean };

export function Testimonials() {
  return (
    <>
      <Title>Testimonials</Title>
      <p className="muted">Use only words a real client gave you, with their permission.</p>
      <Entries<Row, Values>
        table="testimonials"
        noun="testimonial"
        empty="No testimonials yet."
        blank={{ name: '', text: '', eventType: '', visible: true }}
        toValues={(t) => ({ name: t.name, text: t.text, eventType: t.eventType ?? '', visible: t.visible })}
        toBody={(v) => {
          if (!v.name.trim()) return { problem: "Add the client's name" };
          if (!v.text.trim()) return { problem: 'Add what they said' };
          return {
            body: {
              name: v.name.trim(),
              text: v.text.trim(),
              eventType: v.eventType.trim() || null,
              visible: v.visible,
            },
          };
        }}
        label={(t) => ({ title: t.name, meta: t.visible ? (t.eventType ?? 'On the site') : 'Hidden' })}
        fields={(v, set) => (
          <>
            <Field label="Client's name">
              {(p) => (
                <input {...p} maxLength={80} value={v.name} onChange={(e) => set({ name: e.target.value })} />
              )}
            </Field>
            <Field label="What they said">
              {(p) => (
                <textarea
                  {...p}
                  rows={5}
                  maxLength={1500}
                  value={v.text}
                  onChange={(e) => set({ text: e.target.value })}
                />
              )}
            </Field>
            <Field label="Event" hint="Optional, for example Wedding">
              {(p) => (
                <input
                  {...p}
                  maxLength={60}
                  value={v.eventType}
                  onChange={(e) => set({ eventType: e.target.value })}
                />
              )}
            </Field>
            <Check label="Show on the site" checked={v.visible} onChange={(visible) => set({ visible })} />
          </>
        )}
      />
    </>
  );
}
