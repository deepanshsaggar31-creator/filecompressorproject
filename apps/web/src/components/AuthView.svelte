<script lang="ts">
  import {
    AlertCircle,
    ArrowRight,
    Binary,
    CheckCircle2,
    Cpu,
    HardDrive,
    Mail,
    ShieldCheck,
  } from 'lucide-svelte';
  import AlgoIcon from './AlgoIcon.svelte';
  import ClickSpark from './ClickSpark.svelte';
  import DecryptedText from './DecryptedText.svelte';
  import FileBadge from './FileBadge.svelte';
  import ShinyText from './ShinyText.svelte';
  import SpotlightCard from './SpotlightCard.svelte';
  import {
    enterDemoMode,
    requestPasswordReset,
    signInWithEmail,
    signInWithGoogle,
    signUpWithEmail,
  } from '../services/auth';
  import type { AuthUser } from '../types/cmpz';

  interface Props {
    initialMode?: 'login' | 'signup';
    initialError?: string | null;
    onAuthenticated: (user: AuthUser) => void;
  }

  let { initialMode = 'login', initialError = null, onAuthenticated }: Props = $props();

  type AuthTab = 'login' | 'signup' | 'reset';

  let tab = $state<AuthTab>('login');
  let email = $state('');
  let password = $state('');
  let confirmPassword = $state('');
  let error = $state<string | null>(null);
  let notice = $state<string | null>(null);
  let verificationSent = $state(false);
  let submitting = $state(false);
  let googleLoading = $state(false);

  $effect(() => {
    tab = initialMode;
  });

  $effect(() => {
    if (initialError) {
      error = initialError;
    }
  });

  function switchTab(next: AuthTab) {
    tab = next;
    error = null;
    notice = null;
    verificationSent = false;
  }

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    error = null;
    notice = null;

    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      error = 'Enter a valid email address.';
      return;
    }

    if (tab === 'reset') {
      submitting = true;
      const res = await requestPasswordReset(cleanEmail);
      submitting = false;
      if (!res.ok) error = res.message;
      else notice = res.message;
      return;
    }

    if (password.length < 6) {
      error = 'Password must be at least 6 characters.';
      return;
    }

    if (tab === 'signup' && password !== confirmPassword) {
      error = 'Passwords do not match.';
      return;
    }

    submitting = true;
    if (tab === 'login') {
      const result = await signInWithEmail(cleanEmail, password);
      submitting = false;
      if (result.error) {
        error = result.error;
        return;
      }
      if (result.user) onAuthenticated(result.user);
      return;
    }

    const result = await signUpWithEmail(cleanEmail, password);
    submitting = false;
    if (result.error) {
      error = result.error;
      return;
    }
    if (result.requiresVerification) {
      verificationSent = true;
      return;
    }
    if (result.user) onAuthenticated(result.user);
  }

  function handleDemoMode() {
    const demoUser = enterDemoMode(
      email.trim() && email.includes('@') ? email.trim() : 'demo@cmpz.studio'
    );
    onAuthenticated(demoUser);
  }

  async function handleGoogleSignIn() {
    error = null;
    notice = null;
    googleLoading = true;
    const res = await signInWithGoogle();
    if (res.error) {
      error = res.error;
      googleLoading = false;
    }
  }
</script>

<section class="mx-auto flex min-h-[calc(100vh-64px)] max-w-[1040px] flex-col justify-center px-5 py-10 sm:px-7">
  <div class="cmpz-enter mb-4 flex items-center gap-2 text-xs font-medium tracking-[0.14em] text-[#6366F1] tabular-mono">
    <span>00</span>
    <span aria-hidden="true" class="text-[#71717A]">·</span>
    <DecryptedText text="AUTHENTICATE" animateOn="view" speed={35} maxIterations={10} />
  </div>

  <SpotlightCard spotlightColor="#6366f1" intensity={0.12} class="cmpz-enter-delay-1 grid md:grid-cols-12">
    <div class="flex flex-col justify-between gap-8 border-b border-white/[0.08] p-7 sm:p-9 md:col-span-5 md:border-r md:border-b-0">
      <div class="space-y-5">
        <div class="flex items-center gap-3">
          <FileBadge type="HUFF" size="md" />
          <FileBadge type="LZW" size="md" />
          <FileBadge type="BWT" size="md" />
        </div>

        <div class="space-y-2">
          <div class="flex items-center gap-2 text-[11px] font-medium tracking-[0.08em] tabular-mono">
            <ShinyText text="SUPABASE PKCE · TLS READY" color="#818cf8" shineColor="#e0e7ff" speed={3.8} />
          </div>
          <h1 class="font-display text-2xl font-bold tracking-tight text-[#F8FAFC] sm:text-[28px]">
            Byte-exact compression studio
          </h1>
          <p class="text-sm leading-relaxed text-[#A1A1AA]">
            Run isolated Canonical Huffman, LZW, and BWT pipelines with verified CRC-32 checksums and persistent job telemetry.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-3 pt-1 text-[11px] text-[#A1A1AA]">
          <span class="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 tabular-mono">
            <AlgoIcon algorithm="huffman" size={13} color="#FCA5A5" />
            HUFF
          </span>
          <span class="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 tabular-mono">
            <AlgoIcon algorithm="lzw" size={13} color="#A5B4FC" />
            LZW
          </span>
          <span class="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 tabular-mono">
            <AlgoIcon algorithm="bwt" size={13} color="#6EE7B7" />
            BWT
          </span>
        </div>
      </div>

      <ul class="space-y-3.5 border-t border-white/[0.08] pt-6">
        <li class="flex items-start gap-3">
          <Binary class="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
          <div>
            <p class="text-sm font-medium text-[#F8FAFC]">Lossless Byte-Exact</p>
            <p class="text-xs text-[#71717A]">Bit-for-bit verified reconstruction</p>
          </div>
        </li>
        <li class="flex items-start gap-3">
          <ShieldCheck class="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
          <div>
            <p class="text-sm font-medium text-[#F8FAFC]">CRC-32 Integrity Verified</p>
            <p class="text-xs text-[#71717A]">Embedded header checksum validation</p>
          </div>
        </li>
        <li class="flex items-start gap-3">
          <HardDrive class="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
          <div>
            <p class="text-sm font-medium text-[#F8FAFC]">Batch &amp; Single Up to 25 MB</p>
            <p class="text-xs text-[#71717A]">Multi-file queue with safe limits</p>
          </div>
        </li>
        <li class="flex items-start gap-3">
          <Cpu class="mt-0.5 h-4 w-4 shrink-0 text-[#10B981]" />
          <div>
            <p class="text-sm font-medium text-[#F8FAFC]">Worker-Isolated Engine</p>
            <p class="text-xs text-[#71717A]">Bounded pool with timeout protection</p>
          </div>
        </li>
      </ul>
    </div>

    <div class="flex flex-col justify-center p-7 sm:p-9 md:col-span-7">
      {#if verificationSent}
        <div class="space-y-5 py-6 text-center">
          <div class="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#10B981]/40 bg-[#10B981]/14 text-[#10B981]">
            <Mail class="h-5 w-5" />
          </div>
          <div class="space-y-1.5">
            <h2 class="font-display text-xl font-semibold text-[#F8FAFC]">Verify your email</h2>
            <p class="mx-auto max-w-sm text-sm text-[#A1A1AA]">
              We sent a confirmation link to <span class="text-[#F8FAFC]">{email}</span>. Confirm your inbox to activate your account.
            </p>
          </div>
          <div class="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onclick={() => switchTab('login')}
              class="cmpz-btn-secondary rounded-lg px-4 py-2 text-xs font-medium cursor-pointer"
            >
              Back to Log in
            </button>
            <button
              type="button"
              onclick={handleDemoMode}
              class="cmpz-btn-primary rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
            >
              Continue in Demo Mode
            </button>
          </div>
        </div>
      {:else}
        <div class="space-y-6">
          {#if tab !== 'reset'}
            <div class="flex items-center gap-6 border-b border-white/[0.08]">
              <button
                type="button"
                onclick={() => switchTab('login')}
                data-active={tab === 'login' ? 'true' : 'false'}
                class="cmpz-nav-link pb-3 text-sm font-semibold cursor-pointer {tab === 'login'
                  ? 'text-[#F8FAFC]'
                  : 'text-[#71717A] hover:text-[#A1A1AA]'}"
              >
                Log in
              </button>
              <button
                type="button"
                onclick={() => switchTab('signup')}
                data-active={tab === 'signup' ? 'true' : 'false'}
                class="cmpz-nav-link pb-3 text-sm font-semibold cursor-pointer {tab === 'signup'
                  ? 'text-[#F8FAFC]'
                  : 'text-[#71717A] hover:text-[#A1A1AA]'}"
              >
                Sign up
              </button>
            </div>
          {:else}
            <div class="border-b border-white/[0.08] pb-3">
              <h2 class="font-display text-lg font-semibold text-[#F8FAFC]">Reset password</h2>
              <p class="mt-1 text-xs text-[#A1A1AA]">
                Enter your account email and we will send a PKCE recovery link.
              </p>
            </div>
          {/if}

          {#if error}
            <div
              role="alert"
              class="flex items-start gap-2.5 rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#FCA5A5]"
            >
              <AlertCircle class="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          {/if}

          {#if notice}
            <div
              role="status"
              class="flex items-start gap-2.5 rounded-xl border border-[#10B981]/35 bg-[#10B981]/12 px-3.5 py-2.5 text-xs leading-relaxed text-[#6EE7B7]"
            >
              <CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          {/if}

          <form onsubmit={handleSubmit} class="space-y-4" novalidate>
            <div class="space-y-1.5">
              <label for="auth-email" class="text-xs font-medium text-[#A1A1AA]">Email address</label>
              <input
                id="auth-email"
                type="email"
                autocomplete="email"
                required
                bind:value={email}
                placeholder="you@domain.com"
                class="w-full rounded-lg border border-white/12 bg-black/40 px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#52525B] focus:border-[#6366F1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]/40"
              />
            </div>

            {#if tab !== 'reset'}
              <div class="space-y-1.5">
                <div class="flex items-center justify-between">
                  <label for="auth-password" class="text-xs font-medium text-[#A1A1AA]">Password</label>
                  {#if tab === 'login'}
                    <button
                      type="button"
                      onclick={() => switchTab('reset')}
                      class="text-xs font-medium text-[#818CF8] hover:text-[#A5B4FC] cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  {/if}
                </div>
                <input
                  id="auth-password"
                  type="password"
                  autocomplete={tab === 'login' ? 'current-password' : 'new-password'}
                  required
                  bind:value={password}
                  placeholder="At least 6 characters"
                  class="w-full rounded-lg border border-white/12 bg-black/40 px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#52525B] focus:border-[#6366F1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]/40"
                />
              </div>
            {/if}

            {#if tab === 'signup'}
              <div class="space-y-1.5">
                <label for="auth-confirm" class="text-xs font-medium text-[#A1A1AA]">Confirm password</label>
                <input
                  id="auth-confirm"
                  type="password"
                  autocomplete="new-password"
                  required
                  bind:value={confirmPassword}
                  placeholder="Repeat password"
                  class="w-full rounded-lg border border-white/12 bg-black/40 px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder:text-[#52525B] focus:border-[#6366F1] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]/40"
                />
              </div>
            {/if}

            <ClickSpark class="w-full">
              <button
                type="submit"
                disabled={submitting}
                class="cmpz-btn-primary mt-1 flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold disabled:opacity-60 cursor-pointer"
              >
                <span>
                  {submitting
                    ? 'Working...'
                    : tab === 'login'
                      ? 'Log in'
                      : tab === 'signup'
                        ? 'Create account'
                        : 'Send reset link'}
                </span>
                <ArrowRight class="h-4 w-4" />
              </button>
            </ClickSpark>
          </form>

          {#if tab === 'reset'}
            <button
              type="button"
              onclick={() => switchTab('login')}
              class="text-xs font-medium text-[#A1A1AA] hover:text-[#F8FAFC] cursor-pointer"
            >
              ← Back to Log in
            </button>
          {/if}

          <div class="space-y-3 border-t border-white/[0.08] pt-5">
            <button
              type="button"
              onclick={handleGoogleSignIn}
              disabled={googleLoading || submitting}
              class="flex w-full items-center justify-center gap-2.5 rounded-lg border border-white/15 bg-white/[0.05] px-4 py-2.5 text-xs font-semibold text-[#F8FAFC] transition hover:border-white/25 hover:bg-white/[0.09] disabled:opacity-60 cursor-pointer"
            >
              <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              <span>{googleLoading ? 'Redirecting to Google...' : 'Continue with Google'}</span>
            </button>
            <button
              type="button"
              onclick={handleDemoMode}
              class="cmpz-btn-secondary flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold cursor-pointer"
            >
              Continue in Demo Mode
            </button>
            <p class="text-center text-[11px] text-[#71717A]">
              Supabase PKCE ready via <span class="tabular-mono">VITE_SUPABASE_URL</span> &amp; <span class="tabular-mono">VITE_SUPABASE_ANON_KEY</span>.
            </p>
          </div>
        </div>
      {/if}
    </div>
  </SpotlightCard>
</section>
