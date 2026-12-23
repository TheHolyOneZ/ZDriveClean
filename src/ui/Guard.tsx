import { Component, type ReactNode } from "react";
import { Button } from "./Button";
import { Empty } from "./Bits";

export class Guard extends Component<{ children: ReactNode }, { error: string | null }> {
  state = { error: null as string | null };

  static getDerivedStateFromError(e: unknown) {
    return { error: String(e instanceof Error ? e.message : e) };
  }

  render() {
    if (this.state.error === null) return this.props.children;
    return (
      <Empty title="This view ran into a problem" action={<Button onClick={() => this.setState({ error: null })}>Load it again</Button>}>
        Your files and flagged items aren't affected. <span className="data selectable">{this.state.error}</span>
      </Empty>
    );
  }
}
