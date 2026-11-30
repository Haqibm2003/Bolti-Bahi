import { Component, type ReactNode } from 'react'

/** A bug on one screen must not end a meeting: saved entries are safe, so reloading carries on. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <main role="alert" className="mx-auto max-w-[480px] space-y-4 p-6 text-center text-xl font-bold">
        <p>कुछ गड़बड़ हुई। आपकी बही सुरक्षित है।</p>
        <p className="text-base font-normal text-muted">Something went wrong. Your saved books are safe.</p>
        <button type="button" onClick={() => location.reload()} className="min-h-14 w-full rounded-2xl bg-navy text-white">
          फिर से खोलें · Reopen
        </button>
      </main>
    )
  }
}
