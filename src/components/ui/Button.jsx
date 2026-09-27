import React from 'react';
import Spinner from './Spinner.jsx';

/**
 * Single button primitive shared by every shell screen and (eventually) the
 * workspace toolbar — mirrors flowblocks.html's .btn/.btn.primary/.btn.plain
 * classes so there is exactly one button system in the product, not two.
 *
 * variant: 'default' | 'primary' | 'plain' | 'danger'
 * as: element or component to render (defaults to 'button'); pass Link for navigation
 * loading: shows the activity indicator ahead of the label, marks the button busy and disables it
 */
const Button = React.forwardRef(function Button({ variant = 'default', size, solid, as: As = 'button', className = '', loading = false, disabled, children, ...props }, ref) {
  const classes = ['btn', variant !== 'default' && variant, solid && 'solid', size, className].filter(Boolean).join(' ');
  const busyProps = loading ? { 'aria-busy': true } : {};
  return <As ref={ref} className={classes} disabled={disabled || loading || undefined} {...busyProps} {...props}>
    {loading && <Spinner size={size === 'sm' ? 13 : 15} />}
    {children}
  </As>;
});
export default Button;
