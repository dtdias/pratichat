import React from "react";

import { makeStyles } from "@material-ui/core/styles";
import { green } from "@material-ui/core/colors";
import { CircularProgress, Button } from "@material-ui/core";

const useStyles = makeStyles(theme => ({
	button: {
		position: "relative",
	},

	buttonProgress: {
		color: green[500],
		position: "absolute",
		top: "50%",
		left: "50%",
		marginTop: -12,
		marginLeft: -12,
	},
}));

const ButtonWithSpinner = ({ loading, children, spinnerSize = 24, ...rest }) => {
	const classes = useStyles();

	return (
		<Button className={classes.button} disabled={loading} aria-busy={loading || undefined} {...rest}>
			{children}
			{loading && (
				<CircularProgress size={spinnerSize} className={classes.buttonProgress} aria-label="Carregando" />
			)}
		</Button>
	);
};

export default ButtonWithSpinner;
