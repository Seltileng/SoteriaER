import { useState } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { PASSWORD_MIN_LENGTH } from '../lib/auth';

export default function PasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete = 'password',
  placeholder = 'Enter your password',
  hint,
  disabled = false,
  required = true,
}) {
  const [show, setShow] = useState(false);
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="input-with-icon input-with-icon--password">
        <Lock size={18} aria-hidden="true" />
        <input
          id={id}
          name={id}
          type={show ? 'text' : 'password'}
          autoComplete={autoComplete}
          placeholder={placeholder}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          disabled={disabled}
          required={required}
          minLength={autoComplete === 'new-password' ? PASSWORD_MIN_LENGTH : undefined}
        />
        <button
          type="button"
          className="password-toggle"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? 'Hide password' : 'Show password'}
          aria-pressed={show}
        >
          {show ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      </div>
      {hint ? <p className="field-hint">{hint}</p> : null}
    </div>
  );
}
