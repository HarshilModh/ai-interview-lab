package dev.practice.board.web;

import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
class WebConfiguration implements WebMvcConfigurer {
    private final CurrentUser currentUser;

    WebConfiguration(CurrentUser currentUser) {
        this.currentUser = currentUser;
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        // Signing in and resetting a password happen before anyone is known.
        registry.addInterceptor(currentUser).addPathPatterns("/posts/**");
    }
}
