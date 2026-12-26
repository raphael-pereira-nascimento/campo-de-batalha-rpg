import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error, info);
  }

  componentDidUpdate(prevProps) {
    // Trocar de tela limpa o erro da tela anterior, sem recarregar a página.
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  reset = () => this.setState({ hasError: false });

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-page">
          <h1>Ops! Algo deu errado.</h1>
          <p>Um erro inesperado aconteceu nesta tela.</p>
          {this.props.onBack && (
            <button type="button" onClick={this.props.onBack}>
              Voltar
            </button>
          )}
          <button type="button" onClick={this.reset}>
            Tentar novamente
          </button>
          <button type="button" onClick={() => window.location.reload()}>
            Recarregar
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
