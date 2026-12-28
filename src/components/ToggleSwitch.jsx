export default function ToggleSwitch({
  checked,
  onChange,
  disabled = false,
  label,
  large = false,
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      className={`switch${large ? ' switch--large' : ''}${checked ? ' is-on' : ''}`}
      onClick={onChange}
      disabled={disabled}
    >
      <span className="switch__thumb" aria-hidden="true" />
    </button>
  );
}
