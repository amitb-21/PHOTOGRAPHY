import { galleryPin } from '@studio/shared';
import { useState, type FormEvent } from 'react';
import { Check, Field, Submit, useFeedback } from '../ui';
import { toPaise, toRupeeText } from './catalog';

export interface GallerySettings {
  pin: string;
  selectionLimit: number | null;
  extraPrice: number;
  downloads: boolean;
}

export const randomPin = () =>
  String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1_000_000).padStart(6, '0');

/** PIN, how many photos are included, the price of each extra one, and downloads. */
export function GalleryForm({
  start,
  included = null,
  action,
  onSave,
  onCancel,
}: {
  start?: GallerySettings;
  /** From the booked package, for a new gallery. */
  included?: number | null;
  action: string;
  onSave: (v: GallerySettings) => Promise<void>;
  onCancel?: () => void;
}) {
  const { fail } = useFeedback();
  const [pin, setPin] = useState(() => start?.pin || randomPin());
  const [limited, setLimited] = useState(start ? start.selectionLimit !== null : true);
  const [limit, setLimit] = useState(String(start?.selectionLimit ?? included ?? 100));
  const [price, setPrice] = useState(toRupeeText(start?.extraPrice ?? 0));
  const [downloads, setDownloads] = useState(start?.downloads ?? true);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!galleryPin.safeParse(pin).success) return fail(new Error('The PIN is 6 digits'));
    const count = Number(limit);
    if (limited && (!Number.isInteger(count) || count < 1))
      return fail(new Error('Enter how many photos are included'));
    const paise = limited ? toPaise(price || '0') : 0;
    if (paise === null || paise < 0) return fail(new Error('Enter the price in rupees, or 0'));
    setBusy(true);
    try {
      await onSave({ pin, selectionLimit: limited ? count : null, extraPrice: paise, downloads });
    } catch (err) {
      fail(err);
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} noValidate>
      <Field label="PIN" hint="6 digits. The customer types it to open the gallery.">
        {(p) => (
          <input
            {...p}
            inputMode="numeric"
            autoComplete="off"
            maxLength={6}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          />
        )}
      </Field>
      <Check label="Limit how many photos they can pick for free" checked={limited} onChange={setLimited} />
      {limited && (
        <>
          <Field
            label="Photos included"
            hint={
              included ? `The package says ${included}. Change it if you agreed something else.` : undefined
            }
          >
            {(p) => (
              <input {...p} inputMode="numeric" value={limit} onChange={(e) => setLimit(e.target.value)} />
            )}
          </Field>
          <Field label="Price for each extra photo (₹)" hint="0 means extra photos are free.">
            {(p) => (
              <input {...p} inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
            )}
          </Field>
        </>
      )}
      <Check
        label="The customer can download the watermarked photos"
        checked={downloads}
        onChange={setDownloads}
      />
      <div className="a-row">
        {onCancel && (
          <button type="button" className="btn btn--ghost" onClick={onCancel}>
            Cancel
          </button>
        )}
        <Submit busy={busy}>{action}</Submit>
      </div>
    </form>
  );
}
