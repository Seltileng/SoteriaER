import { useEffect, useId, useState } from 'react';
import {
  BellRing,
  CheckCircle2,
  Info,
  LoaderCircle,
  PhoneCall,
} from 'lucide-react';
import Modal from './Modal';
import { sendAlert } from '../lib/api';
import { telHref } from '../lib/format';

const QUICK_NOTES = ['Heavy bleeding', 'Head injury', 'Trouble breathing', 'Child'];
const MAX_NOTE = 240;

export default function AlertModal({ hospital, open, onClose, onSent }) {
  const [note, setNote] = useState('');
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const noteId = useId();

  useEffect(() => {
    if (open) {
      setNote('');
      setStatus('idle');
      setError('');
    }
  }, [open, hospital?.id]);

  if (!hospital) return null;

  const sending = status === 'sending';
  const close = () => {
    if (!sending) onClose?.();
  };

  const addQuickNote = (text) => {
    setNote((previous) => {
      if (previous.toLowerCase().includes(text.toLowerCase())) return previous;
      const next = previous.trim() ? `${previous.trim()}; ${text}` : text;
      return next.slice(0, MAX_NOTE);
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (sending) return;
    setStatus('sending');
    setError('');
    try {
      await sendAlert({ hospitalId: hospital.id, note: note.trim() });
      setStatus('success');
      onSent?.(hospital.id);
    } catch (requestError) {
      setStatus('error');
      setError(
        requestError?.message ||
          "The alert could not be sent. Call the hospital or 112 instead.",
      );
    }
  };

  const callLink = telHref(hospital.phone);

  return (
    <Modal
      open={open}
      onClose={close}
      title={status === 'success' ? 'Alert sent' : 'Alert hospital'}
      dismissible={!sending}
      size="sm"
    >
      {status === 'success' ? (
        <div className="alert-success" role="status">
          <span className="alert-success__icon" aria-hidden="true">
            <CheckCircle2 size={30} />
          </span>
          <h3>Alert sent to {hospital.name}</h3>
          <p>
            The hospital has been told to expect a possible crash victim. That does
            not mean they have accepted the patient.
          </p>
          <div className="callout callout--warning">
            <Info size={18} aria-hidden="true" />
            <p>
              <strong>This is not a bed reservation.</strong> Call the hospital to
              confirm they can take the patient, or call 112 if the person is in
              danger.
            </p>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn--ghost" onClick={close}>
              Done
            </button>
            {callLink ? (
              <a className="btn btn--primary" href={callLink}>
                <PhoneCall size={17} aria-hidden="true" />
                Call hospital
              </a>
            ) : null}
          </div>
        </div>
      ) : (
        <form className="form-stack" onSubmit={handleSubmit}>
          <p className="alert-hospital-name">{hospital.name}</p>

          <div className="callout callout--warning">
            <Info size={18} aria-hidden="true" />
            <p>
              An alert asks the hospital to prepare. <strong>It is not a guaranteed
              bed or a promise of care.</strong> Call ahead to confirm.
            </p>
          </div>

          <div className="field">
            <label htmlFor={noteId}>
              Note for the emergency desk <span className="field__optional">(optional)</span>
            </label>
            <textarea
              id={noteId}
              data-autofocus
              rows={3}
              maxLength={MAX_NOTE}
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="e.g. 2 victims, possible head injury, arriving in 15 minutes"
              disabled={sending}
            />
            <div className="field__meta">
              <span>Don't include names or private details.</span>
              <span>
                {note.length}/{MAX_NOTE}
              </span>
            </div>
          </div>

          <div className="quick-notes" aria-label="Quick note options">
            {QUICK_NOTES.map((item) => {
              const selected = note.toLowerCase().includes(item.toLowerCase());
              return (
                <button
                  key={item}
                  type="button"
                  className={`quick-chip${selected ? ' is-selected' : ''}`}
                  onClick={() => addQuickNote(item)}
                  disabled={sending || selected}
                  aria-pressed={selected}
                >
                  {item}
                </button>
              );
            })}
          </div>

          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="modal-actions">
            <button
              type="button"
              className="btn btn--ghost"
              onClick={close}
              disabled={sending}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn--alert-solid" disabled={sending}>
              {sending ? (
                <LoaderCircle className="spin" size={17} aria-hidden="true" />
              ) : (
                <BellRing size={17} aria-hidden="true" />
              )}
              {sending ? 'Sending alert…' : 'Send alert'}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
