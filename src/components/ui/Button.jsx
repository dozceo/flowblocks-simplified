import React from 'react';

/**
 * Single button primitive shared by every shell screen and (eventually) the
 * workspace toolbar — mirrors flowblocks.html's .btn/.btn.primary/.btn.plain
 * classes so there is exactly one button system in the product, not two.
 *
 * variant: 'default' | 'primary' | 'plain' | 'danger'
 * as: element or component to render (defaults to 'button'); pass Link for navigation
 */
const Button = React.forwardRef(function Button({ variant = 'default', size, solid, as: As = 'button', className = '', ...props }, ref) {
  const classes = ['btn', variant !== 'default' && variant, solid && 'solid', size, className].filter(Boolean).join(' ');
  return <As ref={ref} className={classes} {...props} />;
});
export default Button;
