#!/bin/bash
# VICI GitHub Setup Script
# Run this once to configure branch protection for both repos.
# Requires: gh CLI authenticated with admin access to vici-dev-team org.

set -e

echo "=== VICI GitHub Setup ==="
echo ""

# ---- Backend Repo ----
BACKEND_REPO="vici-dev-team/vici-backend"
echo "Setting up $BACKEND_REPO..."

# Create develop branch from main
echo "  Creating develop branch..."
gh api repos/$BACKEND_REPO/git/refs \
  -f ref="refs/heads/develop" \
  -f sha="$(gh api repos/$BACKEND_REPO/git/ref/heads/main --jq '.object.sha')" \
  2>/dev/null || echo "  develop branch already exists"

# Set develop as default branch (PRs default to develop)
echo "  Setting develop as default branch..."
gh api repos/$BACKEND_REPO \
  -X PATCH \
  -f default_branch="develop" \
  --silent

# Protect main branch
echo "  Protecting main branch..."
gh api repos/$BACKEND_REPO/branches/main/protection \
  -X PUT \
  -F required_status_checks='{"strict":true,"contexts":["check"]}' \
  -F enforce_admins=false \
  -F required_pull_request_reviews='{"required_approving_review_count":1,"dismiss_stale_reviews":true}' \
  -F restrictions=null \
  --silent 2>/dev/null || echo "  (may need GitHub Pro for branch protection)"

# Protect develop branch
echo "  Protecting develop branch..."
gh api repos/$BACKEND_REPO/branches/develop/protection \
  -X PUT \
  -F required_status_checks='{"strict":false,"contexts":["check"]}' \
  -F enforce_admins=false \
  -F required_pull_request_reviews='{"required_approving_review_count":1}' \
  -F restrictions=null \
  --silent 2>/dev/null || echo "  (may need GitHub Pro for branch protection)"

echo "  Backend done."
echo ""

# ---- Frontend Repo ----
FRONTEND_REPO="vici-dev-team/vici-frontend"
echo "Setting up $FRONTEND_REPO..."

# Create develop branch from main (if main exists)
echo "  Creating develop branch..."
gh api repos/$FRONTEND_REPO/git/refs \
  -f ref="refs/heads/develop" \
  -f sha="$(gh api repos/$FRONTEND_REPO/git/ref/heads/main --jq '.object.sha' 2>/dev/null)" \
  2>/dev/null || echo "  develop branch may need manual creation (push main first)"

# Set develop as default
echo "  Setting develop as default branch..."
gh api repos/$FRONTEND_REPO \
  -X PATCH \
  -f default_branch="develop" \
  --silent 2>/dev/null || echo "  (frontend may not have commits yet)"

echo "  Frontend done."
echo ""

echo "=== Setup Complete ==="
echo ""
echo "Next steps:"
echo "1. Add team members as collaborators:"
echo "   gh api repos/$BACKEND_REPO/collaborators/USERNAME -X PUT -f permission=write"
echo "   gh api repos/$FRONTEND_REPO/collaborators/USERNAME -X PUT -f permission=write"
echo ""
echo "2. Replace @goals-person, @community-person, @rudra in .github/CODEOWNERS with real GitHub usernames"
echo ""
echo "3. Push frontend initial commit:"
echo "   cd /Users/rudrabhardwaj/vici-frontend/vici_app && git add . && git commit -m 'feat: initial Flutter app' && git push -u origin main"
echo "   Then re-run this script to create frontend develop branch"
