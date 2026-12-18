import React, { forwardRef, useState } from 'react';
import { Icon } from './icons';

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'id'> & {
  id: string;
  /** Extra classes for the input itself (e.g. a taller min-height). */
  inputClassName?: string;
  /** Controlled visibility, for forms where one choice applies to several fields. */
  shown?: boolean;
  onShownChange?: (v: boolean) => void;
};

/**
 * Password field with an eye button inside its right edge. The button keeps a
 * fixed name and reports its state with aria-pressed, so screen readers hear
 * "Нууц үгийг харуулах, дарагдсан" instead of a label that flips.
 */
export const PasswordInput = forwardRef<HTMLInputElement, Props>(function PasswordInput(
  { id, inputClassName = '', shown, onShownChange, ...rest },
  ref,
) {
  const [own, setOwn] = useState(false);
  const show = shown ?? own;
  const toggle = () => (onShownChange ? onShownChange(!show) : setOwn((v) => !v));
  return (
    <div className="pw-wrap">
      <input ref={ref} id={id} className={`in pw-in ${inputClassName}`} type={show ? 'text' : 'password'} {...rest} />
      <button
        type="button"
        className="pw-eye"
        aria-label="Нууц үгийг харуулах"
        aria-pressed={show}
        aria-controls={id}
        title={show ? 'Нууц үгийг нуух' : 'Нууц үгийг харуулах'}
        onClick={toggle}
      >
        <Icon name={show ? 'eyeOff' : 'eye'} size={20} />
      </button>
    </div>
  );
});
