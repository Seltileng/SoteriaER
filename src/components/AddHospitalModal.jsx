import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  BedDouble,
  Droplet,
  Info,
  LoaderCircle,
  Plus,
  Siren,
  Wind,
} from 'lucide-react';
import Modal from './Modal';
import ToggleSwitch from './ToggleSwitch';
import { createAdminHospital } from '../lib/api';
import { DEMO_MODE } from '../lib/config';

const EMPTY_FORM = {
  name: '',
  phone: '',
  lat: '',
  lng: '',
  accepting: false,
  beds: false,
  oxygen: false,
  blood: false,
  verified: false,
};

const STATUS_FIELDS = [
  {
    key: 'accepting',
    label: 'Accepting emergencies',
    help: 'Taking new road-crash patients now.',
    Icon: Siren,
  },
  {
    key: 'beds',
    label: 'Beds',
    help: 'A bed is free for a crash victim.',
    Icon: BedDouble,
  },
  {
    key: 'oxygen',
    label: 'Oxygen',
    help: 'Oxygen supply is available.',
    Icon: Wind,
  },
  {
    key: 'blood',
    label: 'Blood',
    help: 'Blood for transfusion is available.',
    Icon: Droplet,
  },
];

function parseNumber(value) {
  return Number(String(value).trim().replace(',', '.'));
}

function validate(form) {
  const errors = {};
  if (form.name.trim().length < 2) {
    errors.name = 'Enter the hospital name.';
  }
  const digits = form.phone.replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) {
    errors.phone = 'Enter a phone number with 7 to 15 digits.';
  }
  const lat = parseNumber(form.lat);
  const lng = parseNumber(form.lng);
  if (!Number.isFinite(lat) || lat < 4 || lat > 14) {
    errors.lat = 'Enter a latitude between 4 and 14 (e.g. 6.5244).';
  }
  if (!Number.isFinite(lng) || lng < 2 || lng > 15) {
    errors.lng = 'Enter a longitude between 2 and 15 (e.g. 3.3792).';
  }
  return { errors, lat, lng };
}

export default function AddHospitalModal({ open, onClose, onCreated, token }) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setForm(EMPTY_FORM);
    setFieldErrors({});
    setError('');
    setSubmitting(false);
  }, [open]);

  const updateField = (key, value) => {
    setForm((previous) => ({ ...previous, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((previous) => ({ ...previous, [key]: undefined }));
    }
  };

  const close = () => {
    if (submitting) return;
    onClose?.();
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submitting) return;

    const { errors, lat, lng } = validate(form);
    setFieldErrors(errors);
    setError('');

    const firstError = Object.keys(errors)[0];
    if (firstError) {
      document.getElementById(`add-hospital-${firstError}`)?.focus();
      return;
    }

    const payload = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      lat,
      lng,
      accepting: Boolean(form.accepting),
      beds: Boolean(form.beds),
      oxygen: Boolean(form.oxygen),
      blood: Boolean(form.blood),
      verified: Boolean(form.verified),
    };

    setSubmitting(true);
    try {
      const created = await createAdminHospital(token, payload);
      onCreated?.(created);
      onClose?.();
    } catch (requestError) {
      setError(
        requestError?.message ||
          "The hospital could not be added. Check the details and try again.",
      );
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Add hospital"
      size="md"
      dismissible={!submitting}
    >
      <form className="form-stack" onSubmit={handleSubmit} noValidate>
        {DEMO_MODE ? (
          <div className="callout callout--sample">
            <Info size={17} aria-hidden="true" />
            <p>
              <strong>Sample mode.</strong> This hospital is added only to the sample
              data saved in this browser. It is not sent to a live service.
            </p>
          </div>
        ) : null}

        <div className="form-grid">
          <div className="field field--full">
            <label htmlFor="add-hospital-name">Hospital name</label>
            <input
              id="add-hospital-name"
              data-autofocus
              type="text"
              value={form.name}
              onChange={(event) => updateField('name', event.target.value)}
              placeholder="e.g. General Hospital, Ikeja"
              maxLength={100}
              autoComplete="off"
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.name)}
              aria-describedby={fieldErrors.name ? 'add-hospital-name-error' : undefined}
            />
            {fieldErrors.name ? (
              <p className="field-error" id="add-hospital-name-error">
                {fieldErrors.name}
              </p>
            ) : null}
          </div>

          <div className="field field--full">
            <label htmlFor="add-hospital-phone">Phone number</label>
            <input
              id="add-hospital-phone"
              type="tel"
              inputMode="tel"
              value={form.phone}
              onChange={(event) => updateField('phone', event.target.value)}
              placeholder="e.g. +234 800 000 0000"
              maxLength={30}
              autoComplete="off"
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.phone)}
              aria-describedby={fieldErrors.phone ? 'add-hospital-phone-error' : undefined}
            />
            {fieldErrors.phone ? (
              <p className="field-error" id="add-hospital-phone-error">
                {fieldErrors.phone}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label htmlFor="add-hospital-lat">Latitude</label>
            <input
              id="add-hospital-lat"
              type="text"
              inputMode="decimal"
              value={form.lat}
              onChange={(event) => updateField('lat', event.target.value)}
              placeholder="e.g. 6.5244"
              autoComplete="off"
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.lat)}
              aria-describedby={
                fieldErrors.lat ? 'add-hospital-lat-error' : 'add-hospital-coords-hint'
              }
            />
            {fieldErrors.lat ? (
              <p className="field-error" id="add-hospital-lat-error">
                {fieldErrors.lat}
              </p>
            ) : null}
          </div>

          <div className="field">
            <label htmlFor="add-hospital-lng">Longitude</label>
            <input
              id="add-hospital-lng"
              type="text"
              inputMode="decimal"
              value={form.lng}
              onChange={(event) => updateField('lng', event.target.value)}
              placeholder="e.g. 3.3792"
              autoComplete="off"
              disabled={submitting}
              aria-invalid={Boolean(fieldErrors.lng)}
              aria-describedby={
                fieldErrors.lng ? 'add-hospital-lng-error' : 'add-hospital-coords-hint'
              }
            />
            {fieldErrors.lng ? (
              <p className="field-error" id="add-hospital-lng-error">
                {fieldErrors.lng}
              </p>
            ) : null}
          </div>
        </div>

        <p className="field-hint" id="add-hospital-coords-hint">
          Find these on the hospital&apos;s map pin. In Nigeria, latitude is roughly
          4–14 and longitude 2–15.
        </p>

        <fieldset className="status-fieldset">
          <legend>Reported status</legend>
          <p className="field-hint">
            Only turn on what the hospital has confirmed. Everything starts off for
            safety.
          </p>
          <div className="form-toggle-grid">
            {STATUS_FIELDS.map(({ key, label, help, Icon }) => (
              <div
                key={key}
                className={`form-toggle-row${form[key] ? ' is-on' : ''}`}
              >
                <span className="form-toggle-row__icon" aria-hidden="true">
                  <Icon size={17} />
                </span>
                <div className="form-toggle-row__copy">
                  <strong>{label}</strong>
                  <small>{help}</small>
                </div>
                <ToggleSwitch
                  checked={Boolean(form[key])}
                  onChange={() => updateField(key, !form[key])}
                  disabled={submitting}
                  label={`${label}: ${form[key] ? 'on' : 'off'}`}
                />
              </div>
            ))}
          </div>
        </fieldset>

        <div className={`form-toggle-row form-toggle-row--verified${form.verified ? ' is-on' : ''}`}>
          <span className="form-toggle-row__icon" aria-hidden="true">
            <BadgeCheck size={18} />
          </span>
          <div className="form-toggle-row__copy">
            <strong>Verified listing</strong>
            <small>I have checked this hospital&apos;s details.</small>
          </div>
          <ToggleSwitch
            checked={Boolean(form.verified)}
            onChange={() => updateField('verified', !form.verified)}
            disabled={submitting}
            label={`Verified listing: ${form.verified ? 'on' : 'off'}`}
          />
        </div>

        {error ? (
          <p className="form-error" role="alert">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{error}</span>
          </p>
        ) : null}

        <div className="modal-actions">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={close}
            disabled={submitting}
          >
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={submitting}>
            {submitting ? (
              <LoaderCircle className="spin" size={17} aria-hidden="true" />
            ) : (
              <Plus size={17} aria-hidden="true" />
            )}
            {submitting ? 'Adding hospital…' : 'Add hospital'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
