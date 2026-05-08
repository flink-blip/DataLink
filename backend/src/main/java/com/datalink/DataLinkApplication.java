package com.datalink;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class DataLinkApplication {
    public static void main(String[] args) {
        SpringApplication.run(DataLinkApplication.class, args);
    }
}
