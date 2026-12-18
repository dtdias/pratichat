import React, { useContext } from "react";
import { Route as RouterRoute, Redirect } from "react-router-dom";

import { AuthContext } from "../context/Auth/AuthContext";
import BackdropLoading from "../components/BackdropLoading";

/**
 * Rota privada. `adminOnly`: só o perfil admin entra pela URL (não só pelo menu). Quem não é admin é
 * redirecionado para "/". Enquanto o usuário carrega, mostra o carregamento (sem render da tela).
 */
const Route = ({ component: Component, isPrivate = false, adminOnly = false, ...rest }) => {
	const { isAuth, loading, user } = useContext(AuthContext);

	if (!isAuth && isPrivate) {
		return (
			<>
				{loading && <BackdropLoading />}
				<Redirect to={{ pathname: "/login", state: { from: rest.location } }} />
			</>
		);
	}

	if (isAuth && !isPrivate) {
		return (
			<>
				{loading && <BackdropLoading />}
				<Redirect to={{ pathname: "/", state: { from: rest.location } }} />;
			</>
		);
	}

	if (adminOnly && isAuth) {
		if (loading) {
			return <BackdropLoading />;
		}
		if (user?.profile !== "admin") {
			return <Redirect to={{ pathname: "/", state: { from: rest.location } }} />;
		}
	}

	return (
		<>
			{loading && <BackdropLoading />}
			<RouterRoute {...rest} component={Component} />
		</>
	);
};

export default Route;
