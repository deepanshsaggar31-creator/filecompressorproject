<script lang="ts">
  import { ArrowRight, LogOut, Menu, User, X } from 'lucide-svelte';
  import BrandLogo from './BrandLogo.svelte';
  import type { AppView, AuthUser, HealthStatus } from '../types/cmpz';

  interface Props {
    activeView: AppView;
    user: AuthUser | null;
    health: HealthStatus;
    onNavigate: (view: AppView) => void;
    onOpenAuth: (mode: 'login' | 'signup') => void;
    onSignOut: () => void;
  }

  let { activeView, user, health, onNavigate, onOpenAuth, onSignOut }: Props = $props();

  const NAV_ITEMS: readonly { id: Exclude<AppView, 'auth'>; label: string }[] = [
    { id: 'workspace', label: 'Workspace' },
    { id: 'benchmark', label: 'Benchmark' },
    { id: 'history', label: 'History' },
  ];

  let mobileOpen = $state(false);
  let userMenuOpen = $state(false);
  let healthHovered = $state(false);

  const healthColor = $derived(
    health.status === 'online'
      ? '#10B981'
      : health.status === 'demo'
        ? '#6366F1'
        : '#F59E0B'
  );

  function handleNavClick(view: AppView) {
    mobileOpen = false;
    userMenuOpen = false;
    onNavigate(view);
  }
</script>

<header
  data-ui-overlay
  class="sticky top-0 right-0 left-0 z-20 h-[64px] w-full border-b border-white/[0.08] bg-[#06070a]/75 backdrop-blur-md"
>
  <div class="mx-auto flex h-full max-w-[1360px] items-center justify-between gap-4 px-5 sm:px-7">
    <BrandLogo onNavigate={() => handleNavClick('workspace')} />

    <nav aria-label="Primary" class="hidden md:flex items-center gap-7">
      {#each NAV_ITEMS as item (item.id)}
        {@const active = activeView === item.id}
        <button
          type="button"
          data-active={active ? 'true' : 'false'}
          aria-current={active ? 'page' : undefined}
          onclick={() => handleNavClick(item.id)}
          class="cmpz-nav-link py-1 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer {active
            ? 'text-[#F8FAFC]'
            : 'text-[#A1A1AA] hover:text-[#F8FAFC]'}"
        >
          {item.label}
        </button>
      {/each}
    </nav>

    <div class="hidden md:flex items-center gap-4 shrink-0">
      <div
        role="presentation"
        class="relative"
        onpointerenter={() => (healthHovered = true)}
        onpointerleave={() => (healthHovered = false)}
      >
        <button
          type="button"
          aria-label={health.status === 'online'
            ? `API healthy: ${health.workersActive}/${health.workersMax} workers active`
            : `Local browser engine ready: ${health.latencyMs}ms response`}
          onfocus={() => (healthHovered = true)}
          onblur={() => (healthHovered = false)}
          class="flex h-8 w-8 items-center justify-center rounded-full hover:bg-white/5 transition-colors"
        >
          <span
            class="cmpz-health-pulse h-2 w-2 rounded-full"
            style="background-color: {healthColor};"
          ></span>
        </button>

        {#if healthHovered}
          <div
            role="tooltip"
            class="pointer-events-none absolute top-10 right-0 z-40 w-56 rounded-xl border border-white/12 bg-[#0c0d12]/95 p-3 shadow-2xl"
          >
            <div class="flex items-center justify-between text-xs font-medium text-[#F8FAFC]">
              <span>{health.status === 'online' ? 'API Healthy' : 'Demo Engine Ready'}</span>
              <span class="tabular-mono text-[11px]" style="color: {healthColor};">
                {health.latencyMs} ms
              </span>
            </div>
            <div class="mt-2 space-y-1 text-[11px] text-[#A1A1AA] tabular-mono">
              <div class="flex justify-between">
                <span>Workers</span>
                <span class="text-[#F8FAFC]">{health.workersActive}/{health.workersMax}</span>
              </div>
              <div class="flex justify-between">
                <span>Queue depth</span>
                <span class="text-[#F8FAFC]">{health.queueDepth}</span>
              </div>
              <div class="flex justify-between">
                <span>Status</span>
                <span class="text-[#F8FAFC]">{health.uptimeLabel}</span>
              </div>
            </div>
          </div>
        {/if}
      </div>

      {#if !user}
        <div class="flex items-center gap-3">
          <button
            type="button"
            onclick={() => onOpenAuth('login')}
            class="px-2 py-1.5 text-sm font-medium text-[#A1A1AA] hover:text-[#F8FAFC] whitespace-nowrap transition-colors cursor-pointer"
          >
            Log in
          </button>
          <button
            type="button"
            onclick={() => onOpenAuth('signup')}
            class="cmpz-btn-primary inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap cursor-pointer"
          >
            Sign up
            <ArrowRight class="h-3.5 w-3.5" />
          </button>
        </div>
      {:else}
        <div class="relative flex items-center gap-2">
          <button
            type="button"
            aria-expanded={userMenuOpen}
            onclick={() => (userMenuOpen = !userMenuOpen)}
            class="inline-flex max-w-[200px] items-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs text-[#F8FAFC] hover:bg-white/[0.08] transition-colors cursor-pointer"
          >
            <User class="h-3.5 w-3.5 shrink-0 text-[#6366F1]" />
            <span class="truncate font-medium">{user.email}</span>
          </button>
          <button
            type="button"
            onclick={onSignOut}
            aria-label="Sign out"
            title="Sign out"
            class="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#F8FAFC] whitespace-nowrap transition-colors cursor-pointer"
          >
            <LogOut class="h-3.5 w-3.5" />
            <span>Sign out</span>
          </button>

          {#if userMenuOpen}
            <div class="absolute top-11 right-0 z-40 w-52 rounded-xl border border-white/12 bg-[#0c0d12]/95 p-2 shadow-2xl">
              <div class="border-b border-white/[0.08] px-2.5 py-2">
                <p class="truncate text-xs font-medium text-[#F8FAFC]">{user.email}</p>
                <p class="mt-0.5 text-[11px] text-[#71717A]">
                  {user.mode === 'supabase' ? 'Supabase session' : 'Local Demo Mode'}
                </p>
              </div>
              <button
                type="button"
                onclick={() => handleNavClick('history')}
                class="mt-1 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-[#A1A1AA] hover:bg-white/[0.06] hover:text-[#F8FAFC] cursor-pointer"
              >
                <span>Job History</span>
              </button>
              <button
                type="button"
                onclick={() => {
                  userMenuOpen = false;
                  onSignOut();
                }}
                class="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-[#FCA5A5] hover:bg-red-500/10 cursor-pointer"
              >
                <LogOut class="h-3.5 w-3.5" />
                <span>Sign out</span>
              </button>
            </div>
          {/if}
        </div>
      {/if}
    </div>

    <button
      type="button"
      aria-expanded={mobileOpen}
      aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
      onclick={() => (mobileOpen = !mobileOpen)}
      class="inline-flex md:hidden h-9 w-9 items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-[#F8FAFC]"
    >
      {#if mobileOpen}
        <X class="h-4 w-4" />
      {:else}
        <Menu class="h-4 w-4" />
      {/if}
    </button>
  </div>

  {#if mobileOpen}
    <div class="md:hidden border-b border-white/10 bg-[#0c0d12]/95 px-5 py-4 backdrop-blur-md">
      <div class="flex flex-col gap-1">
        {#each NAV_ITEMS as item (item.id)}
          {@const active = activeView === item.id}
          <button
            type="button"
            onclick={() => handleNavClick(item.id)}
            class="flex items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium {active
              ? 'bg-[#6366F1]/15 text-[#F8FAFC] border border-[#6366F1]/40'
              : 'text-[#A1A1AA] hover:bg-white/5 hover:text-[#F8FAFC]'}"
          >
            <span>{item.label}</span>
          </button>
        {/each}
      </div>
      <div class="mt-4 flex flex-col gap-2 border-t border-white/[0.08] pt-4">
        <div class="flex items-center justify-between px-1 text-xs text-[#A1A1AA]">
          <span class="flex items-center gap-2">
            <span class="h-2 w-2 rounded-full" style="background-color: {healthColor};"></span>
            {health.status === 'online' ? 'API Healthy' : 'Demo Engine Ready'}
          </span>
          <span class="tabular-mono text-[#71717A]">{health.latencyMs} ms</span>
        </div>
        {#if !user}
          <div class="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onclick={() => {
                mobileOpen = false;
                onOpenAuth('login');
              }}
              class="cmpz-btn-secondary rounded-lg px-3 py-2 text-xs font-medium"
            >
              Log in
            </button>
            <button
              type="button"
              onclick={() => {
                mobileOpen = false;
                onOpenAuth('signup');
              }}
              class="cmpz-btn-primary rounded-lg px-3 py-2 text-xs font-semibold"
            >
              Sign up →
            </button>
          </div>
        {:else}
          <div class="mt-2 flex items-center justify-between gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2">
            <span class="truncate text-xs text-[#F8FAFC]">{user.email}</span>
            <button
              type="button"
              onclick={() => {
                mobileOpen = false;
                onSignOut();
              }}
              class="text-xs font-medium text-[#FCA5A5] shrink-0"
            >
              Sign out
            </button>
          </div>
        {/if}
      </div>
    </div>
  {/if}
</header>
