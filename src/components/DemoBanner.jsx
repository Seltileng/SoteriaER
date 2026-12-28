import { Info } from 'lucide-react';

export default function DemoBanner({ variant = 'light', className = '', children }) {
  return (
    <div className={`demo-banner demo-banner--${variant} ${className}`.trim()} role="note">
      <Info size={16} strokeWidth={2.2} aria-hidden="true" />
      <p>
        <strong>Sample data.</strong>{' '}
        {children || 'This demo is not connected to live hospital feeds. Do not use it to make a real medical decision.'}
      </p>
    </div>
  );
}
