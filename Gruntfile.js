module.exports = function(grunt) {
    // Get the private server script directory (adjust path as needed for your OS)
    var private_directory = grunt.option('private_directory') || 'C:/Users/UserNameHere/AppData/Local/Screeps/Scripts/127_0_0_1___21025/default';

    grunt.loadNpmTasks('grunt-rsync');
    grunt.loadNpmTasks('grunt-contrib-clean');

    grunt.initConfig({
        clean: {
            'dist': ['dist']
        },

        rsync: {
            options: {
                syncDestIgnoreExcl: true,
                args: ["--verbose", "--checksum"], // Use checksum to ensure only changed files are synced
                recursive: true
            },
            dist: {
                options: {
                    src: ['dist/*.js'],
                    dest: private_directory,
                }
            }
        },
    });

    // Register a custom task for the private server
    grunt.registerTask('push-pserver', ['clean', 'rsync:dist']);
;
