import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, AlertCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { getApiErrorMessage } from '../api/client.js';
import { AuthShell } from '../components/AuthShell.jsx';

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (name.trim().length < 2) {
      setError('Full name must be at least 2 characters.');
      return;
    }
    if (!email.trim()) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      setError('Password must be at least 8 characters and include a letter and a number.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await register({ name: name.trim(), email: email.trim(), password });
      navigate('/', { replace: true });
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to create account.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      heading="Create your account"
      subheading="Start registering webhook endpoints and inspecting real signed deliveries."
      footer={
        <span>
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-[#3B82F6] hover:text-blue-400">
            Sign in
          </Link>
        </span>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error && (
          <div className="flex items-start gap-2.5 rounded-md border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-200">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label htmlFor="reg-name" className="block text-xs font-medium text-[#CBD5E1]">
            Full name
          </label>
          <input
            id="reg-name"
            type="text"
            autoComplete="name"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Alex Rivera"
            className="mt-1.5 w-full rounded-md border border-slate-400/20 bg-[#111722] px-3 py-2 text-sm text-[#E6ECF2] placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="reg-email" className="block text-xs font-medium text-[#CBD5E1]">
            Work email
          </label>
          <input
            id="reg-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            className="mt-1.5 w-full rounded-md border border-slate-400/20 bg-[#111722] px-3 py-2 text-sm text-[#E6ECF2] placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="reg-password" className="block text-xs font-medium text-[#CBD5E1]">
            Password
          </label>
          <input
            id="reg-password"
            type="password"
            autoComplete="new-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="8+ chars, letters & numbers"
            className="mt-1.5 w-full rounded-md border border-slate-400/20 bg-[#111722] px-3 py-2 text-sm text-[#E6ECF2] placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
          />
        </div>

        <div>
          <label htmlFor="reg-confirm" className="block text-xs font-medium text-[#CBD5E1]">
            Confirm password
          </label>
          <input
            id="reg-confirm"
            type="password"
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat your password"
            className="mt-1.5 w-full rounded-md border border-slate-400/20 bg-[#111722] px-3 py-2 text-sm text-[#E6ECF2] placeholder:text-[#475569] focus:border-[#3B82F6] focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="flex w-full items-center justify-center gap-2 rounded-md bg-[#3B82F6] px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-blue-500 disabled:opacity-60 cursor-pointer"
        >
          {submitting ? 'Creating account…' : 'Create account'}
          {!submitting && <ArrowRight className="h-4 w-4" />}
        </button>
      </form>
    </AuthShell>
  );
}
