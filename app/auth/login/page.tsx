'use client';
import { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { safeRedirect } from '@/lib/auth-flow';
import Link from 'next/link';
import { supabase } from '@/lib/supabase';
import { GraduationCap, Eye, EyeOff, Loader2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { useT, LanguageSwitch } from '@/components/I18n';

function LoginForm() {
  const { t } = useT();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      router.push(safeRedirect(searchParams.get('redirect')));
    } catch (err: any) {
      toast.error(err.message || t('auth.loginFailed'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F8F8] flex items-center justify-center p-4">
      <div className="w-full max-w-md">
        <div className="mb-3 flex justify-end"><LanguageSwitch /></div>
        <div className="text-center mb-8">
          <Link href="/" className="inline-flex items-center gap-2 mb-4">
            <div className="w-10 h-10 bg-indigo-600 rounded-xl flex items-center justify-center">
              <GraduationCap size={20} className="text-white" />
            </div>
            <span className="font-black text-xl">Edvance</span>
          </Link>
          <h1 className="text-2xl font-black">{t('auth.welcomeBack')}</h1>
          <p className="text-gray-500 text-sm mt-1">
            {t('auth.noAccount')}{' '}
            <Link href="/auth/signup" className="text-indigo-600 font-semibold">{t('auth.signUpFree')}</Link>
          </p>
        </div>

        <div className="bg-white rounded-3xl p-8 shadow-sm border border-black/5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="text-sm font-semibold block mb-1">{t('auth.email')}</label>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)} required
                placeholder="you@gmail.com"
                className="w-full px-4 py-3 rounded-2xl border border-gray-200 focus:outline-none focus:border-indigo-500 text-sm" />
            </div>
            <div>
              <label className="text-sm font-semibold block mb-1">{t('auth.password')}</label>
              <div className="relative">
                <input type={showPw ? 'text' : 'password'} value={password}
                  onChange={e => setPassword(e.target.value)} required
                  className="w-full px-4 py-3 rounded-2xl border border-gray-200 focus:outline-none focus:border-indigo-500 text-sm pr-12" />
                <button type="button" onClick={() => setShowPw(!showPw)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400">
                  {showPw ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>
            <button type="submit" disabled={loading}
              className="w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white rounded-2xl font-bold text-sm flex items-center justify-center gap-2">
              {loading ? <><Loader2 size={16} className="animate-spin" /> {t('auth.signingIn')}</> : t('auth.signInBtn')}
            </button>
          </form>
          <div className="text-center mt-4 space-y-2">
            <Link href="/auth/reset" className="text-xs text-gray-400 hover:text-gray-600 block">
              {t('auth.forgot')}
            </Link>
            <p className="text-xs text-gray-400">
              {t('auth.pastqPrompt')}{' '}
              <a href={process.env.NEXT_PUBLIC_PASTQ_URL || 'https://pastq.co'}
                target="_blank" rel="noopener noreferrer"
                className="text-green-600 font-semibold">
                {t('auth.visitPastq')}
              </a>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return <Suspense><LoginForm /></Suspense>;
}
