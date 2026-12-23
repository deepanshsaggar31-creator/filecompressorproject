<script lang="ts">
  import { onMount } from 'svelte';
  import AuthView from './components/AuthView.svelte';
  import BenchmarkView from './components/BenchmarkView.svelte';
  import HistoryView from './components/HistoryView.svelte';
  import LightTunnel from './components/LightTunnel.svelte';
  import Navbar from './components/Navbar.svelte';
  import WorkspaceView from './components/WorkspaceView.svelte';
  import { deleteJob, fetchHealth, fetchJobs } from './services/api';
  import {
    clearSession,
    consumePendingAuthError,
    getStoredUser,
    getValidAccessToken,
    resolveSupabaseSession,
    signOutUser,
  } from './services/auth';
  import type { AppView, AuthUser, HealthStatus, JobRecord } from './types/cmpz';

  const VALID_VIEWS: readonly AppView[] = ['workspace', 'benchmark', 'history', 'auth'];

  function getInitialView(): AppView {
    if (typeof window === 'undefined') return 'workspace';
    const param = new URLSearchParams(window.location.search).get('view');
    if (param && VALID_VIEWS.includes(param as AppView)) {
      return param as AppView;
    }
    return 'workspace';
  }

  let view = $state<AppView>(getInitialView());
  let authMode = $state<'login' | 'signup'>('login');
  let authError = $state<string | null>(null);
  let user = $state<AuthUser | null>(getStoredUser());
  let health = $state<HealthStatus>({
    status: 'demo',
    workersActive: 0,
    workersMax: 4,
    queueDepth: 0,
    uptimeLabel: 'Local Engine',
    latencyMs: 12,
  });
  let jobs = $state<JobRecord[]>([]);
  let workspaceFile = $state<File | null>(null);

  function navigate(nextView: AppView) {
    view = nextView;
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (nextView === 'workspace') url.searchParams.delete('view');
      else url.searchParams.set('view', nextView);
      window.history.replaceState({}, '', url.toString());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  async function refreshJobs() {
    jobs = await fetchJobs();
  }

  onMount(async () => {
    health = await fetchHealth();
    const resolved = await resolveSupabaseSession();
    const oauthError = consumePendingAuthError();
    if (oauthError) {
      authError = oauthError;
      view = 'auth';
    }
    if (resolved) {
      user = resolved;
    } else if (user?.mode === 'supabase') {
      const validToken = await getValidAccessToken();
      if (!validToken) {
        clearSession();
        user = null;
      }
    }
    await refreshJobs();
  });

  function handleOpenAuth(mode: 'login' | 'signup') {
    authMode = mode;
    authError = null;
    navigate('auth');
  }

  function handleAuthenticated(authedUser: AuthUser) {
    authError = null;
    user = authedUser;
    refreshJobs();
    navigate('workspace');
  }

  async function handleSignOut() {
    await signOutUser();
    user = null;
    await refreshJobs();
  }

  async function handleDeleteJob(id: string) {
    await deleteJob(id);
    jobs = jobs.filter((job) => job.id !== id);
  }
</script>

<div class="relative min-h-screen w-full bg-[#06070a] text-[#F8FAFC]">
  <div class="pointer-events-none fixed inset-0 z-0 h-full w-full">
    <LightTunnel
      cableColor="#ffffff"
      pulseColor="#ffffff"
      cableCount={56}
      pulseDensity={0.5}
      flowDirection="inward"
      mouseInteraction
      clickSurge
    />
    <div aria-hidden="true" class="pointer-events-none fixed inset-0 bg-[#06070a]/42"></div>
  </div>

  <Navbar
    activeView={view}
    {user}
    {health}
    onNavigate={navigate}
    onOpenAuth={handleOpenAuth}
    onSignOut={handleSignOut}
  />

  <main class="relative z-10">
    {#if view === 'auth'}
      <AuthView initialMode={authMode} initialError={authError} onAuthenticated={handleAuthenticated} />
    {:else if view === 'workspace'}
      <WorkspaceView
        {user}
        {jobs}
        selectedFile={workspaceFile}
        onSelectFile={(file) => (workspaceFile = file)}
        onJobCreated={refreshJobs}
        onNavigateHistory={() => navigate('history')}
        onOpenAuth={handleOpenAuth}
      />
    {:else if view === 'benchmark'}
      <BenchmarkView {workspaceFile} onJobCreated={refreshJobs} />
    {:else if view === 'history'}
      <HistoryView {jobs} onDeleteJob={handleDeleteJob} />
    {/if}
  </main>
</div>
