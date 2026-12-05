/**
 * English language pack
 *
 * Keys must match zh-CN.ts word for word. Missing keys fall back to zh-CN.
 *
 * @author yijiu2025
 * @since 2026-12-03
 */
import ui from './ui.en';

export default {
  common: {
    confirm: 'Confirm',
    cancel: 'Cancel',
    save: 'Save',
    saving: 'Saving…',
    saved: 'Saved',
    delete: 'Delete',
    remove: 'Remove',
    export: 'Export',
    import: 'Import',
    search: 'Search',
    reset: 'Reset',
    refresh: 'Refresh',
    loading: 'Loading…',
    loadFailed: 'Failed to load',
    noData: 'No data',
    back: 'Back',
    close: 'Close',
    create: 'Create',
    edit: 'Edit',
    view: 'View',
    yes: 'Yes',
    no: 'No',
    all: 'All',
    total: '{n} total',
    detail: 'Details',
    status: 'Status',
    enable: 'Enable',
    disable: 'Disable',
    unknown: 'Unknown',
    success: 'Success',
    failed: 'Operation failed'
  },
  shell: {
    title: 'Admin Console',
    dashboard: 'Dashboard',
    signOut: 'Sign out',
    messages: 'Messages',
    toggleTheme: 'Toggle theme',
    switchLocale: 'Switch language',
    back: 'Back'
  },
  error: {
    notFoundTitle: 'Page not found',
    notFoundDesc: 'This page may have been removed or never existed.',
    deniedTitle: 'Access denied',
    deniedDesc: 'Your account does not have permission to access this page.',
    noAccessTitle: 'Not available',
    unavailableTitle: 'Service unavailable',
    unavailableDesc: 'Please try again later or contact an administrator.',
    goDashboard: 'Back to dashboard'
  },
  login: {
    title: 'Sign in',
    subtitle: 'Sign in with unified identity authentication',
    switchAccount: 'Switch account',
    loading: 'Redirecting to sign in…',
    failed: 'Sign in failed, please retry'
  },
  monitor: {
    operLog: 'Audit log',
    loginLog: 'Login log',
    firewall: 'Firewall',
    dashboard: 'Overview'
  },
  settings: {
    profile: 'Profile settings',
    appearance: 'Appearance',
    themeColor: 'Accent color',
    themePackage: 'Interface style',
    language: 'Language',
    density: 'Display density',
    background: 'Background',
    devices: 'Signed-in devices',
    followSystem: 'Follow system'
  },
  ...ui
};
