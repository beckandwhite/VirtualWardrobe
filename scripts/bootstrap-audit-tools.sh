#!/usr/bin/env bash
#
# bootstrap-audit-tools.sh - Bootstrap and verify static analysis security tooling
#
# This script installs SAST/secret-scanning tools relevant to TypeScript codebases.
# It provides a `--check` mode to verify readiness before audit runs.
#
# Usage:
#   ./scripts/bootstrap-audit-tools.sh --check     # Verify all tools are installed
#   ./scripts/bootstrap-audit-tools.sh             # Install and verify (same as --check)
#

set -euo pipefail

# Tool versions to install
SEMVER="0.10.0"
GITLEAKS_VER="8.19.0"

# Detect platform
if [[ "$(uname)" == "Darwin" ]]; then
    PLATFORM="macos"
elif [[ "$(uname)" == "Linux" ]]; then
    PLATFORM="linux"
else
    echo "Warning: Unsupported platform '${uname}'. Brew installation may not work." >&2
fi

# Function to print usage
usage() {
    cat <<EOF
Usage: $(basename "$0") [--check]

Bootstrap security audit tooling for TypeScript codebases.

Options:
  --check    Verify all required tools are installed (exits non-zero if missing)
  -h, --help Show this help message

Required tools:
  semgrep   Static application security testing (SAST)
  gitleaks  Detect secrets committed to git history

Note: This is for TypeScript/Node.js repositories. Python-based tools
      (bandit, pip-audit, pip-licenses, safety) are not applicable here.
EOF
    exit 0
}

# Function to print error and exit with failure
fail() {
    echo "ERROR: $1" >&2
    exit 1
}

# Parse arguments
CHECK_MODE="false"
while [[ $# -gt 0 ]]; do
    case "$1" in
        --check)
            CHECK_MODE="true"
            shift
            ;;
        -h|--help)
            usage
            ;;
        *)
            fail "Unknown option: $1"
            ;;
    esac
done

# If no arguments, default to installation mode (not check)
if [[ "$CHECK_MODE" == "false" ]]; then
    echo "--- Installation Mode ---"
    echo ""
    # Install semgrep
    echo "Installing semgrep..."
    if ! brew install semgrep &>/dev/null; then
        echo "✗ Failed to install semgrep via Homebrew" >&2
        fail "semgrep installation failed"
    fi
    echo "✓ semgrep installed successfully"
    
    # Install gitleaks
    echo ""
    echo "Installing gitleaks..."
    if ! brew install gitleaks &>/dev/null; then
        echo "✗ Failed to install gitleaks via Homebrew" >&2
        fail "gitleaks installation failed"
    fi
    echo "✓ gitleaks installed successfully"
    
    echo ""
    echo "--- Verification ---"
fi

echo "=== Audit Tool Bootstrap ==="
echo ""

# Check if semgrep is installed
check_semgrep() {
    if command -v semgrep &>/dev/null; then
        SEMVER_INSTALLED=$(semgrep --version | sed -n 's/.*ver //p' | tr -d ' ')
        echo "✓ semgrep version $SEMVER_INSTALLED found"
        return 0
    else
        echo "✗ semgrep not found" >&2
        return 1
    fi
}

# Check if gitleaks is installed
check_gitleaks() {
    if command -v gitleaks &>/dev/null; then
        GITLEAKS_VER_INSTALLED=$(gitleaks version | awk '{print $NF}')
        echo "✓ gitleaks version $GITLEAKS_VER_INSTALLED found"
        return 0
    else
        echo "✗ gitleaks not found" >&2
        return 1
    fi
}

# Check if brew is available
check_brew() {
    if ! command -v brew &>/dev/null; then
        echo "Warning: brew not found. Cannot install tools via Homebrew." >&2
        return 1
    fi
    return 0
}

echo "--- Verification Mode ---"

if [[ "$CHECK_MODE" == "true" ]]; then
    SEMGREP_OK=false
    GITLEAKS_OK=false
    
    if check_semgrep 2>/dev/null; then
        SEMGREP_OK=true
    fi
    
    if check_gitleaks 2>/dev/null; then
        GITLEAKS_OK=true
    fi
    
    echo ""
    
    if [[ "$SEMGREP_OK" == "true" && "$GITLEAKS_OK" == "true" ]]; then
        echo "All required audit tools are installed."
        exit 0
    else
        echo ""
        echo "Missing audit tools:"
        [[ "$SEMGREP_OK" == "false" ]] && echo "  - semgrep (for static analysis / SAST)"
        [[ "$GITLEAKS_OK" == "false" ]] && echo "  - gitleaks (for git-history secret scanning)"
        echo ""
        echo "Run without --check to install these tools." >&2
        exit 1
    fi
else
    echo "--- Installation Mode ---"
    
    # Check if brew is available
    if ! check_brew; then
        echo ""
        echo "ERROR: Homebrew is not installed. Please install it first:" >&2
        echo "  /bin/bash -c \"\$(curl -L https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)\"" >&2
        exit 1
    fi
    
    # Install semgrep
    echo ""
    echo "Installing semgrep..."
    if ! brew install semgrep &>/dev/null; then
        echo "✗ Failed to install semgrep via Homebrew" >&2
        fail "semgrep installation failed"
    fi
    echo "✓ semgrep installed successfully"
    
    # Install gitleaks
    echo ""
    echo "Installing gitleaks..."
    if ! brew install gitleaks &>/dev/null; then
        echo "✗ Failed to install gitleaks via Homebrew" >&2
        fail "gitleaks installation failed"
    fi
    echo "✓ gitleaks installed successfully"
    
    echo ""
    echo "--- Verification ---"
    
    # Verify installations
    if ! check_semgrep; then
        echo "✗ semgrep verification failed" && exit 1
    fi
    
    if ! check_gitleaks; then
        echo "✗ gitleaks verification failed" && exit 1
    fi
    
    echo ""
    echo "=== Audit tooling setup complete ==="
    echo "SAST tool (semgrep) and secrets scanner (gitleaks) are ready."
fi
