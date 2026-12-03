# Design: GymHeart

This shared system keeps every existing route, page action, field, handler and content while applying the Vantage theme to the frontend.

## System
- Genre: modern-minimal
- Theme: Vantage, steel palette with a lime signal
- Surface: blue-black paper, pale steel text and rules, lime only for primary or selected states
- Type: Geologica for display and body, with the existing sans stack as fallback
- Tokens: `tokens.css`
- Shared browser and focus rules: `base.css`
- Page and component styling: `vantage.css`

## Screens
- Marketing pages: index, facilities, coaches and services
- Authentication: auth
- Member, coach and admin tools: user-dashboard, coach-dashboard and admin-dashboard
- The member home hero keeps its full-viewport photograph behind the transparent header; the index hero remains left-aligned and readable.
- Existing course, schedule, profile, nutrition and admin content stays in place.

## Controls
- Primary and selected: lime with dark ink
- Secondary: dark steel surface with light steel ink
- Hover and focus: explicit contrast step and visible focus ring; selected header navigation stays legible
- Inputs: dark wells, steel border, lime focus and native radio indicators

## Motion
- Existing page interactions stay intact; reduced-motion preferences are respected.
