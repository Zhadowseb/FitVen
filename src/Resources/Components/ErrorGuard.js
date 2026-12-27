import { Component } from "react";

/**
 * Keeps an error in one part of the screen from taking the rest with it: when
 * something under it throws while it is drawn, `fallback` is drawn instead.
 *
 * `onError` is told once for each error. A new `resetKey` tries again - the
 * data changed, or the person picked another look. It catches what React
 * draws, not what a button or a request does.
 */
export default class ErrorGuard extends Component {
  state = { failed: false, resetKey: this.props.resetKey };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  static getDerivedStateFromProps(props, state) {
    return props.resetKey === state.resetKey
      ? null
      : { failed: false, resetKey: props.resetKey };
  }

  componentDidCatch(error) {
    this.props.onError?.(error);
  }

  render() {
    return this.state.failed ? (this.props.fallback ?? null) : this.props.children;
  }
}
