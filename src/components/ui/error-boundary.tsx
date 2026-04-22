"use client"

import { Component, ReactNode } from "react"
import { AlertTriangle } from "lucide-react"
import { Button } from "./button"
import { EmptyState } from "./empty-state"

interface Props {
  children: ReactNode
  fallback?: ReactNode
}

interface State {
  hasError: boolean
  error?: Error
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false }
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error }
  }

  componentDidCatch(error: Error) {
    console.error("TeamFooty error:", error)
  }

  render() {
    if (this.state.hasError) {
      return (
        this.props.fallback || (
          <div className="max-w-md mx-auto mt-16">
            <EmptyState
              icon={<AlertTriangle />}
              title="Something went wrong"
              description={
                this.state.error?.message ||
                "Unexpected error. Reload to try again — most things here are idempotent so you won't lose progress."
              }
              action={
                <Button
                  onClick={() => {
                    this.setState({ hasError: false, error: undefined })
                    window.location.reload()
                  }}
                >
                  Reload
                </Button>
              }
            />
          </div>
        )
      )
    }

    return this.props.children
  }
}
