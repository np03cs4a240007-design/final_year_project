// Password help. EquipShare has no password-reset-by-email yet (no email delivery is set up),
// so this page says so plainly instead of offering a form that would do nothing.
import { ArrowLeft, KeyRound, UserRound } from 'lucide-react';
import { Link } from 'react-router-dom';
import Button from '../components/ui/Button.jsx';
import { AuthPanel } from '../layouts/AuthLayout.jsx';

export default function ForgotPasswordPage() {
  return (
    <AuthPanel
      title="Forgot your password?"
      description="Resetting a password by email is not available in this version of EquipShare."
      footer={<Link to="/login" className="inline-flex items-center gap-1.5 font-medium text-forest underline-offset-4 hover:underline"><ArrowLeft aria-hidden="true" size={15} />Back to log in</Link>}
    >
      <ul className="space-y-4 text-sm">
        <li className="flex gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-control bg-forest-tint text-forest"><UserRound aria-hidden="true" size={18} /></span>
          <div>
            <p className="font-medium">Still logged in on another device?</p>
            <p className="mt-0.5 text-sage">Open <span className="text-ink">Profile and settings</span> there and change your password. Your other devices are then signed out.</p>
          </div>
        </li>
        <li className="flex gap-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-control bg-forest-tint text-forest"><KeyRound aria-hidden="true" size={18} /></span>
          <div>
            <p className="font-medium">Remembered it?</p>
            <p className="mt-0.5 text-sage">Passwords are case-sensitive. Check that Caps Lock is off and try again.</p>
          </div>
        </li>
      </ul>
      <Button to="/login" variant="secondary" size="lg" block className="mt-6">Try logging in again</Button>
    </AuthPanel>
  );
}
